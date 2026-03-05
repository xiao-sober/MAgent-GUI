# MAGENT Desktop

MAGENT Desktop is a **local-first** multimodal AI Agent GUI for controlling your **computer** and **browser** with natural language.

## Core Features

- Local Computer Operator (keyboard/mouse + screenshots)
- Local Browser Operator (local browser automation)
- Run visualization (message stream, screenshot gallery, markers)
- Control & interrupt (start/stop/pause/resume)
- Config system (VLM endpoint/model, loops, presets)

## Quick Start

See `docs/quick-start.md`.

## Knowledge Base

See `docs/knowledge-base.md` (local multimodal KB powered by DashScope `qwen3-vl-embedding`).

## Project Layout

- `backend/`: Electron main process + preload
- `frontend/`: renderer UI (React)
- `packages/`: shared libraries used by the app

## Scope

Remote computer/browser operators are intentionally removed in this fork.
