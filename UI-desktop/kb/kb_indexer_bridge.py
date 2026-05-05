import base64
import json
import os
import sqlite3
import sys
import time
from dataclasses import dataclass
from http import HTTPStatus
from pathlib import Path
from typing import Any, Iterable

import dashscope
import hnswlib


DEFAULT_MODEL = "qwen3-vl-embedding"
DEFAULT_DIM = 1024
DEFAULT_MAX_ELEMENTS = 10000
RECORDS_REF_PREFIX = "records://"


def _now_ms() -> int:
    return int(time.time() * 1000)


def _emit(obj: dict) -> None:
    sys.stdout.write(json.dumps(obj, ensure_ascii=False) + "\n")
    sys.stdout.flush()


def _get_env(name: str) -> str | None:
    value = os.environ.get(name)
    if value is None:
        return None
    value = value.strip()
    return value or None


def _default_kb_root() -> str:
    if os.name == "nt":
        return r"E:\KnowledgeBase"
    home = str(Path.home())
    return str(Path(home) / "KnowledgeBase")


def _resolved_artifact_root() -> Path | None:
    value = _get_env("MAGENT_RESOLVED_ARTIFACT_ROOT") or _get_env("MAGENT_ARTIFACT_ROOT")
    if not value:
        return None
    return Path(value).resolve()


def _ensure_dirs(kb_root: Path) -> dict[str, Path]:
    dirs = {
        "root": kb_root,
        "meta": kb_root / "kb.meta",
        "raw": kb_root / "raw",
        "index": kb_root / "index",
        "cache": kb_root / "cache",
        "tmp": kb_root / "tmp",
        "exports": kb_root / "exports",
        "hnsw": kb_root / "index" / "hnsw",
    }
    for p in dirs.values():
        p.mkdir(parents=True, exist_ok=True)
    (dirs["raw"] / "sessions").mkdir(parents=True, exist_ok=True)
    return dirs


def _connect_sqlite(sqlite_path: Path) -> sqlite3.Connection:
    conn = sqlite3.connect(str(sqlite_path))
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA synchronous=NORMAL;")
    conn.execute("PRAGMA temp_store=MEMORY;")
    return conn


def _init_schema(conn: sqlite3.Connection) -> None:
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS kb_meta (
          k TEXT PRIMARY KEY,
          v TEXT NOT NULL
        )
        """
    )
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS kb_doc (
          doc_id TEXT PRIMARY KEY,
          int_id INTEGER UNIQUE NOT NULL,
          doc_type TEXT NOT NULL,
          session_id TEXT,
          run_id TEXT,
          step_seq INTEGER,
          step_seq_start INTEGER,
          step_seq_end INTEGER,
          run_started_at_ms INTEGER,
          instruction_text TEXT,
          assistant_summary TEXT,
          context_text TEXT,
          actions_json TEXT,
          before_image_rel_path TEXT,
          before_image_mime TEXT,
          som_rel_path TEXT,
          created_at_ms INTEGER
        )
        """
    )
    conn.execute(
        """
        CREATE INDEX IF NOT EXISTS idx_kb_doc_run
        ON kb_doc (session_id, run_id, step_seq)
        """
    )
    conn.execute(
        """
        CREATE INDEX IF NOT EXISTS idx_kb_doc_type
        ON kb_doc (doc_type)
        """
    )
    conn.commit()


def _ensure_kb_doc_columns(conn: sqlite3.Connection) -> None:
    rows = conn.execute("PRAGMA table_info(kb_doc)").fetchall()
    existing_cols = {str(row[1]) for row in rows}
    desired_cols = {
        "step_seq_start": "INTEGER",
        "step_seq_end": "INTEGER",
        "context_text": "TEXT",
    }
    for col_name, col_type in desired_cols.items():
        if col_name in existing_cols:
            continue
        conn.execute(f"ALTER TABLE kb_doc ADD COLUMN {col_name} {col_type}")
    conn.commit()


def _get_meta(conn: sqlite3.Connection, key: str) -> str | None:
    row = conn.execute("SELECT v FROM kb_meta WHERE k = ?", (key,)).fetchone()
    return row[0] if row else None


def _set_meta(conn: sqlite3.Connection, key: str, value: str) -> None:
    conn.execute(
        "INSERT INTO kb_meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v",
        (key, value),
    )
    conn.commit()


def _get_max_int_id(conn: sqlite3.Connection) -> int:
    row = conn.execute("SELECT COALESCE(MAX(int_id), 0) FROM kb_doc").fetchone()
    return int(row[0] or 0)


def _doc_exists(conn: sqlite3.Connection, doc_id: str) -> bool:
    row = conn.execute("SELECT 1 FROM kb_doc WHERE doc_id = ? LIMIT 1", (doc_id,)).fetchone()
    return row is not None


def _read_jsonl(path: Path) -> Iterable[dict]:
    if not path.exists():
        return []
    with path.open("r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            try:
                obj = json.loads(line)
                if isinstance(obj, dict):
                    yield obj
            except Exception:
                continue


def _build_text_for_doc(doc: dict) -> str:
    parts: list[str] = []
    instruction = (doc.get("instruction_text") or "").strip()
    if instruction:
        parts.append(f"Instruction: {instruction}")

    context_text = (doc.get("context_text") or "").strip()
    if context_text:
        parts.append(f"Previous Context: {context_text}")

    doc_type = (doc.get("doc_type") or "step").strip() or "step"
    step_seq_start = doc.get("step_seq_start")
    step_seq_end = doc.get("step_seq_end")
    if doc_type == "chunk":
        if isinstance(step_seq_start, int) and isinstance(step_seq_end, int):
            parts.append(f"Semantic Segment: steps {step_seq_start} to {step_seq_end}")
        elif isinstance(doc.get("step_seq"), int):
            parts.append(f"Semantic Segment: step {int(doc['step_seq'])}")

    summary = (doc.get("assistant_summary") or "").strip()
    if summary:
        parts.append(f"Assistant: {summary}")

    actions = doc.get("actions")
    if isinstance(actions, list) and actions:
        action_types: list[str] = []
        for a in actions:
            if isinstance(a, dict):
                t = a.get("action_type")
                if isinstance(t, str) and t:
                    action_types.append(t)
        if action_types:
            parts.append("Actions: " + ", ".join(action_types))

    # Keep it compact; embeddings work better with focused text.
    return "\n".join(parts).strip()


def _file_to_data_uri(abs_path: Path, mime: str) -> str | None:
    if not abs_path.exists():
        return None
    data = abs_path.read_bytes()
    b64 = base64.b64encode(data).decode("ascii")
    return f"data:{mime};base64,{b64}"


def _resolve_image_ref(kb_root: Path, rel_path: str) -> Path | None:
    rel = str(rel_path or "").strip().replace("\\", "/")
    if not rel:
        return None

    if rel.startswith(RECORDS_REF_PREFIX):
        records_root = _resolved_artifact_root()
        if records_root is None:
            return None
        candidate = (records_root / rel[len(RECORDS_REF_PREFIX) :]).resolve()
        try:
            candidate.relative_to(records_root)
        except Exception:
            return None
        return candidate

    candidate = (kb_root / rel).resolve()
    try:
        candidate.relative_to(kb_root)
    except Exception:
        return None
    return candidate


@dataclass
class EmbedderConfig:
    model: str
    dim: int | None


class DashScopeEmbedder:
    def __init__(self, cfg: EmbedderConfig) -> None:
        self._cfg = cfg

    def embed_fused(self, text: str | None, image_data_uri: str | None) -> list[float]:
        api_key = _get_env("DASHSCOPE_API_KEY")
        if not api_key:
            raise RuntimeError("Missing DASHSCOPE_API_KEY in environment.")

        input_obj: dict[str, Any] = {}
        if text:
            input_obj["text"] = text
        if image_data_uri:
            input_obj["image"] = image_data_uri
        if not input_obj:
            raise ValueError("embed_fused requires text and/or image.")

        kwargs: dict[str, Any] = {}
        if self._cfg.dim:
            kwargs["dimension"] = int(self._cfg.dim)

        resp = dashscope.MultiModalEmbedding.call(
            api_key=api_key,
            model=self._cfg.model,
            input=[input_obj],
            **kwargs,
        )

        if getattr(resp, "status_code", None) != HTTPStatus.OK:
            raise RuntimeError(
                f"DashScope embedding failed: status={getattr(resp, 'status_code', None)}, message={getattr(resp, 'message', None)}"
            )

        out = getattr(resp, "output", None)
        if not isinstance(out, dict):
            raise RuntimeError("DashScope embedding output missing.")

        embeddings = out.get("embeddings")
        if not isinstance(embeddings, list) or not embeddings:
            raise RuntimeError("DashScope embedding output.embeddings missing.")

        emb0 = embeddings[0]
        if not isinstance(emb0, dict) or "embedding" not in emb0:
            raise RuntimeError("DashScope embedding output format unexpected.")

        emb = emb0.get("embedding")
        if not isinstance(emb, list) or not emb:
            raise RuntimeError("DashScope embedding vector missing.")

        return [float(x) for x in emb]


class HnswIndex:
    def __init__(self, dim: int, index_path: Path) -> None:
        self._dim = dim
        self._index_path = index_path
        self._index = hnswlib.Index(space="cosine", dim=dim)
        self._max_elements = DEFAULT_MAX_ELEMENTS
        self._loaded = False

    def load_or_init(self, expected_count: int) -> None:
        self._index_path.parent.mkdir(parents=True, exist_ok=True)

        if self._index_path.exists():
            # hnswlib requires specifying max_elements for load_index in some versions.
            max_el = max(self._max_elements, expected_count + 1024)
            self._index.load_index(str(self._index_path), max_elements=max_el)
            self._max_elements = max_el
            self._loaded = True
            return

        max_el = max(self._max_elements, expected_count + 1024)
        self._index.init_index(max_elements=max_el, ef_construction=200, M=16)
        self._index.set_ef(64)
        self._max_elements = max_el
        self._loaded = True

    def ensure_capacity(self, want_total: int) -> None:
        if want_total <= self._max_elements:
            return
        new_max = max(want_total + 1024, int(self._max_elements * 1.5))
        if hasattr(self._index, "resize_index"):
            self._index.resize_index(new_max)
            self._max_elements = new_max
            return
        raise RuntimeError("HNSW index capacity exceeded and resize_index is unavailable.")

    def add(self, int_id: int, vector: list[float]) -> None:
        self._index.add_items([vector], [int_id])

    def knn(self, vector: list[float], k: int) -> tuple[list[int], list[float]]:
        labels, distances = self._index.knn_query([vector], k=k)
        ids = [int(x) for x in labels[0].tolist()]
        dists = [float(x) for x in distances[0].tolist()]
        return ids, dists

    def save(self) -> None:
        self._index.save_index(str(self._index_path))


class KnowledgeBaseIndexer:
    def __init__(self) -> None:
        kb_root = _get_env("KB_ROOT") or _default_kb_root()
        self.kb_root = Path(kb_root).resolve()
        self.dirs = _ensure_dirs(self.kb_root)

        self.model = _get_env("KB_EMBED_MODEL") or DEFAULT_MODEL
        dim_env = _get_env("KB_EMBED_DIM")
        self.dim: int | None = None
        if dim_env:
            try:
                self.dim = int(dim_env)
            except Exception:
                self.dim = None
        if self.dim is None:
            self.dim = DEFAULT_DIM

        self.embedder = DashScopeEmbedder(EmbedderConfig(model=self.model, dim=self.dim))

        self.sqlite_path = self.dirs["index"] / "kb.sqlite"
        self.conn = _connect_sqlite(self.sqlite_path)
        _init_schema(self.conn)
        _ensure_kb_doc_columns(self.conn)

        # Persist config in meta.
        _set_meta(self.conn, "embed.model", self.model)
        _set_meta(self.conn, "embed.dim", str(self.dim))

        self.index_path = self.dirs["hnsw"] / "fused.bin"
        expected = self._doc_count()
        self.hnsw = HnswIndex(dim=self.dim, index_path=self.index_path)
        self.hnsw.load_or_init(expected)

        self.next_int_id = _get_max_int_id(self.conn) + 1

    def close(self) -> None:
        try:
            self.conn.close()
        except Exception:
            pass

    def _doc_count(self) -> int:
        row = self.conn.execute("SELECT COUNT(1) FROM kb_doc").fetchone()
        return int(row[0] or 0)

    def status(self) -> dict:
        return {
            "kb_root": str(self.kb_root),
            "index": {
                "ready": True,
                "docs_count": self._doc_count(),
                "dim": self.dim,
                "model": self.model,
                "hnsw_path": str(self.index_path),
                "sqlite_path": str(self.sqlite_path),
            },
        }

    def _insert_doc(self, step: dict, int_id: int) -> None:
        self.conn.execute(
            """
            INSERT INTO kb_doc (
              doc_id, int_id, doc_type,
              session_id, run_id, step_seq, step_seq_start, step_seq_end, run_started_at_ms,
              instruction_text, assistant_summary, context_text, actions_json,
              before_image_rel_path, before_image_mime, som_rel_path,
              created_at_ms
            ) VALUES (
              ?, ?, ?,
              ?, ?, ?, ?, ?, ?,
              ?, ?, ?, ?,
              ?, ?, ?,
              ?
            )
            """,
            (
                step.get("doc_id"),
                int_id,
                step.get("doc_type") or "step",
                step.get("session_id"),
                step.get("run_id"),
                step.get("step_seq"),
                step.get("step_seq_start"),
                step.get("step_seq_end"),
                step.get("run_started_at_ms"),
                step.get("instruction_text"),
                step.get("assistant_summary"),
                step.get("context_text"),
                json.dumps(step.get("actions"), ensure_ascii=False) if step.get("actions") is not None else None,
                step.get("before_image_rel_path"),
                step.get("before_image_mime"),
                step.get("som_rel_path"),
                step.get("created_at_ms"),
            ),
        )
        self.conn.commit()

    def ingest_run(self, run_dir: str) -> dict:
        run_path = Path(run_dir).resolve()
        steps_path = run_path / "steps.jsonl"
        chunks_path = run_path / "chunks.jsonl"
        ingested = 0

        docs = [*_read_jsonl(chunks_path), *_read_jsonl(steps_path)]

        for step in docs:
            doc_id = step.get("doc_id")
            if not isinstance(doc_id, str) or not doc_id:
                continue
            if _doc_exists(self.conn, doc_id):
                continue

            text = _build_text_for_doc(step)
            before_rel = step.get("before_image_rel_path")
            before_mime = step.get("before_image_mime") or "image/jpeg"
            image_data_uri: str | None = None
            if isinstance(before_rel, str) and before_rel:
                abs_img = _resolve_image_ref(self.kb_root, before_rel)
                if abs_img:
                    image_data_uri = _file_to_data_uri(abs_img, str(before_mime))

            if not text and not image_data_uri:
                continue

            try:
                vec = self.embedder.embed_fused(text if text else None, image_data_uri)
            except Exception as exc:
                _emit({"type": "error", "message": f"embed failed: {exc}", "doc_id": doc_id})
                continue

            int_id = self.next_int_id
            self.next_int_id += 1

            # Ensure HNSW capacity and add.
            total_after = self._doc_count() + 1
            self.hnsw.ensure_capacity(total_after + 16)
            self.hnsw.add(int_id, vec)

            try:
                self._insert_doc(step, int_id)
            except Exception as exc:
                _emit({"type": "error", "message": f"sqlite insert failed: {exc}", "doc_id": doc_id})
                continue

            ingested += 1

        try:
            self.hnsw.save()
        except Exception as exc:
            _emit({"type": "error", "message": f"hnsw save failed: {exc}"})

        return {"ingested": ingested}

    def search(
        self,
        text: str,
        image_data_uri: str | None,
        top_k: int,
        doc_types: list[str] | None = None,
    ) -> dict:
        q_text = (text or "").strip()
        q_img = image_data_uri.strip() if isinstance(image_data_uri, str) and image_data_uri.strip() else None
        if not q_text and not q_img:
            return {"results": []}
        if self._doc_count() <= 0:
            return {"results": []}

        vec = self.embedder.embed_fused(q_text if q_text else None, q_img)

        k = max(1, min(int(top_k or 10), 50))
        doc_count = self._doc_count()
        candidate_k = min(max(k * 8, 32), doc_count)
        ids, dists = self.hnsw.knn(vec, k=candidate_k)
        allowed_doc_types = {str(doc_type).strip() for doc_type in (doc_types or []) if str(doc_type).strip()}

        results: list[dict] = []
        for int_id, dist in zip(ids, dists):
            row = self.conn.execute(
                """
                SELECT doc_id, doc_type, session_id, run_id, step_seq, step_seq_start, step_seq_end, run_started_at_ms,
                       instruction_text, assistant_summary, context_text,
                       before_image_rel_path, before_image_mime, som_rel_path,
                       actions_json
                FROM kb_doc
                WHERE int_id = ?
                LIMIT 1
                """,
                (int_id,),
            ).fetchone()
            if not row:
                continue
            if allowed_doc_types and str(row[1] or "") not in allowed_doc_types:
                continue

            score = 1.0 - float(dist)  # cosine distance -> similarity
            action_types: list[str] = []
            actions_json = row[14]
            if isinstance(actions_json, str) and actions_json:
                try:
                    actions = json.loads(actions_json)
                    if isinstance(actions, list):
                        for a in actions:
                            if isinstance(a, dict):
                                t = a.get("action_type")
                                if isinstance(t, str) and t:
                                    action_types.append(t)
                except Exception:
                    action_types = []
            results.append(
                {
                    "doc_id": row[0],
                    "doc_type": row[1],
                    "session_id": row[2],
                    "run_id": row[3],
                    "step_seq": row[4],
                    "step_seq_start": row[5],
                    "step_seq_end": row[6],
                    "run_started_at_ms": row[7],
                    "instruction_text": row[8],
                    "assistant_summary": row[9],
                    "context_text": row[10],
                    "before_image_rel_path": row[11],
                    "before_image_mime": row[12],
                    "som_rel_path": row[13],
                    "action_types": action_types,
                    "score": score,
                }
            )
            if len(results) >= k:
                break

        return {"results": results}

    def rebuild(self) -> dict:
        # Reset SQLite + HNSW index; re-ingest all runs.
        self.reset_index()

        raw_sessions = self.dirs["raw"] / "sessions"
        ingested_total = 0
        for steps_file in raw_sessions.glob("**/runs/*/steps.jsonl"):
            run_dir = steps_file.parent
            resp = self.ingest_run(str(run_dir))
            ingested_total += int(resp.get("ingested") or 0)

        try:
            self.hnsw.save()
        except Exception:
            pass

        return {"ok": True, "ingested": ingested_total}

    def reset_index(self) -> dict:
        self.conn.execute("DELETE FROM kb_doc")
        self.conn.commit()

        if self.index_path.exists():
            try:
                self.index_path.unlink()
            except Exception:
                pass
        self.hnsw = HnswIndex(dim=self.dim, index_path=self.index_path)
        self.hnsw.load_or_init(0)
        self.next_int_id = 1
        return {"ok": True}


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    if hasattr(sys.stderr, "reconfigure"):
        sys.stderr.reconfigure(encoding="utf-8")
    if hasattr(sys.stdin, "reconfigure"):
        sys.stdin.reconfigure(encoding="utf-8")

    try:
        indexer = KnowledgeBaseIndexer()
    except Exception as exc:
        _emit({"type": "error", "message": f"KB init failed: {exc}"})
        return 1

    _emit({"type": "status", "status": "ready", **indexer.status()})

    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue

        try:
            cmd = json.loads(line)
        except Exception:
            _emit({"id": "unknown", "ok": False, "error": "Invalid JSON from stdin"})
            continue

        cmd_id = cmd.get("id")
        cmd_type = cmd.get("type")
        if not isinstance(cmd_id, str) or not cmd_id:
            cmd_id = "unknown"

        try:
            if cmd_type == "status":
                _emit({"id": cmd_id, "ok": True, "result": indexer.status()})
            elif cmd_type == "ingest_run":
                run_dir = cmd.get("run_dir")
                if not isinstance(run_dir, str) or not run_dir.strip():
                    raise ValueError("run_dir is required")
                result = indexer.ingest_run(run_dir.strip())
                _emit({"id": cmd_id, "ok": True, "result": result})
            elif cmd_type == "search":
                text = cmd.get("text") or ""
                image_data_uri = cmd.get("image_data_uri")
                top_k = cmd.get("top_k") or 10
                doc_types = cmd.get("doc_types")
                normalized_doc_types = (
                    [str(item).strip() for item in doc_types if str(item).strip()]
                    if isinstance(doc_types, list)
                    else None
                )
                result = indexer.search(
                    str(text),
                    image_data_uri if isinstance(image_data_uri, str) else None,
                    int(top_k),
                    normalized_doc_types,
                )
                _emit({"id": cmd_id, "ok": True, "result": result})
            elif cmd_type == "rebuild":
                result = indexer.rebuild()
                _emit({"id": cmd_id, "ok": True, "result": result})
            elif cmd_type == "reset_index":
                result = indexer.reset_index()
                _emit({"id": cmd_id, "ok": True, "result": result})
            elif cmd_type == "exit":
                indexer.close()
                _emit({"id": cmd_id, "ok": True, "result": {"ok": True}})
                return 0
            else:
                _emit({"id": cmd_id, "ok": False, "error": f"Unknown command type: {cmd_type}"})
        except Exception as exc:
            _emit({"id": cmd_id, "ok": False, "error": str(exc)})

    indexer.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
