import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';

import dotenv from 'dotenv';

import { logger } from '@main/logger';
import { resolveArtifactRoot } from '@main/services/records/artifactStorage';

type PythonChild = ReturnType<typeof spawn>;

type BridgeResponse =
  | { id: string; ok: true; result: unknown }
  | { id: string; ok: false; error: string; details?: unknown };

type Pending = {
  resolve: (value: any) => void;
  reject: (reason: unknown) => void;
  timeout: NodeJS.Timeout;
};

const findWorkspaceRoot = (startDir: string) => {
  let dir = startDir;
  for (let i = 0; i < 10; i += 1) {
    const hasPnpmWorkspace = fs.existsSync(path.join(dir, 'pnpm-workspace.yaml'));
    const hasPackageJson = fs.existsSync(path.join(dir, 'package.json'));
    if (hasPnpmWorkspace && hasPackageJson) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return startDir;
};

const getVenvPythonPath = (workspaceRoot: string) => {
  const win = path.join(workspaceRoot, '.venv', 'Scripts', 'python.exe');
  const unix = path.join(workspaceRoot, '.venv', 'bin', 'python');
  if (process.platform === 'win32' && fs.existsSync(win)) return win;
  if (process.platform !== 'win32' && fs.existsSync(unix)) return unix;
  return null;
};

export class KnowledgeBaseBridge {
  private child: PythonChild | null = null;
  private stdoutBuf = '';
  private pending = new Map<string, Pending>();
  private lastError: string | null = null;

  private isChildRunning() {
    return (
      !!this.child && !this.child.killed && (this.child.exitCode ?? null) === null
    );
  }

  private getWorkspaceRoot() {
    return findWorkspaceRoot(__dirname);
  }

  private getScriptPath(workspaceRoot: string) {
    return path.join(workspaceRoot, 'kb', 'kb_indexer_bridge.py');
  }

  public getLastError() {
    return this.lastError;
  }

  private ensureProcess() {
    if (this.isChildRunning()) return this.child;

    const workspaceRoot = this.getWorkspaceRoot();
    const scriptPath = this.getScriptPath(workspaceRoot);
    if (!fs.existsSync(scriptPath)) {
      this.lastError = `KB indexer script not found: ${scriptPath}`;
      logger.error('[KB] ' + this.lastError);
      return null;
    }

    // Ensure env is loaded for dev when CWD is backend/.
    dotenv.config({ path: path.join(workspaceRoot, '.env') });

    const pythonPath = getVenvPythonPath(workspaceRoot) ?? 'python';

    logger.info('[KB] Spawning python indexer bridge', {
      pythonPath,
      scriptPath,
      workspaceRoot,
    });

    const child = spawn(pythonPath, [scriptPath], {
      cwd: workspaceRoot,
      env: {
        ...process.env,
        PYTHONUTF8: '1',
        PYTHONIOENCODING: 'utf-8',
        MAGENT_RESOLVED_ARTIFACT_ROOT: resolveArtifactRoot().rootDir,
      },
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => this.onStdout(chunk));
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      logger.error('[KB] python stderr:', chunk);
    });

    child.on('error', (error) => {
      this.lastError = `KB python process error: ${String(error)}`;
      logger.error('[KB] python process error', error);
      this.failAllPending(this.lastError);
    });

    child.on('exit', (code, signal) => {
      logger.info('[KB] python process exited', { code, signal });
      this.child = null;
      const msg = `KB python exited (code=${code}, signal=${signal})`;
      this.lastError = msg;
      this.failAllPending(msg);
    });

    this.child = child;
    return child;
  }

  private onStdout(chunk: string) {
    this.stdoutBuf += chunk;
    while (true) {
      const idx = this.stdoutBuf.indexOf('\n');
      if (idx === -1) break;
      const line = this.stdoutBuf.slice(0, idx).trim();
      this.stdoutBuf = this.stdoutBuf.slice(idx + 1);
      if (!line) continue;

      let obj: any;
      try {
        obj = JSON.parse(line);
      } catch {
        logger.error('[KB] Failed to parse python stdout line as JSON', { line });
        continue;
      }

      if (obj && typeof obj === 'object' && typeof obj.id === 'string') {
        const pending = this.pending.get(obj.id);
        if (!pending) continue;
        clearTimeout(pending.timeout);
        this.pending.delete(obj.id);

        const resp = obj as BridgeResponse;
        if (resp.ok) {
          pending.resolve(resp.result);
        } else {
          const err = new Error(resp.error || 'KB python error');
          (err as any).details = (resp as any).details;
          pending.reject(err);
        }
        continue;
      }

      // Non-request events.
      if (obj?.type === 'status') {
        logger.info('[KB] status', obj);
      } else if (obj?.type === 'error') {
        logger.error('[KB] error event', obj);
      } else {
        logger.debug('[KB] event', obj);
      }
    }
  }

  private failAllPending(message: string) {
    for (const [id, pending] of this.pending) {
      clearTimeout(pending.timeout);
      pending.reject(new Error(message));
      this.pending.delete(id);
    }
  }

  private request<T = unknown>(payload: Record<string, unknown>, timeoutMs = 60_000) {
    const child = this.ensureProcess();
    if (!child?.stdin || child.killed) {
      return Promise.reject(new Error(this.lastError || 'KB python not running'));
    }
    const stdin = child.stdin;

    const id = crypto.randomUUID();
    const msg = { id, ...payload };

    return new Promise<T>((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`KB request timeout after ${timeoutMs}ms`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timeout });

      try {
        const ok = stdin.write(`${JSON.stringify(msg)}\n`);
        if (!ok) {
          logger.warn('[KB] stdin backpressure; request queued in OS buffer');
        }
      } catch (error) {
        clearTimeout(timeout);
        this.pending.delete(id);
        reject(error);
      }
    });
  }

  async getStatus() {
    return await this.request<{ [k: string]: any }>({ type: 'status' }, 15_000);
  }

  async ingestRun(runDir: string) {
    return await this.request<{ ingested: number }>({
      type: 'ingest_run',
      run_dir: runDir,
    }, 120_000);
  }

  async resetIndex() {
    return await this.request<{ ok: true }>({ type: 'reset_index' }, 60_000);
  }

  async search(params: {
    text: string;
    image_data_uri?: string;
    top_k?: number;
    doc_types?: string[];
  }) {
    return await this.request<{ results: any[] }>({
      type: 'search',
      text: params.text,
      image_data_uri: params.image_data_uri,
      top_k: params.top_k,
      doc_types: params.doc_types,
    }, 60_000);
  }

  async rebuild() {
    return await this.request<{ ok: true }>({ type: 'rebuild' }, 300_000);
  }

  dispose() {
    this.failAllPending('KB bridge disposed');
    const child = this.child;
    this.child = null;
    this.stdoutBuf = '';

    if (!child) return;
    try {
      child.stdin?.write(`${JSON.stringify({ type: 'exit' })}\n`);
    } catch {
      // ignore
    }
    try {
      child.kill();
    } catch {
      // ignore
    }
  }
}

export const knowledgeBaseBridge = new KnowledgeBaseBridge();
