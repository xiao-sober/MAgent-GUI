/*
 * Copyright (c) 2025 Bytedance, Inc. and its affiliates.
 * SPDX-License-Identifier: Apache-2.0
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

import dotenv from 'dotenv';

import { logger } from '@main/logger';

import { windowManager } from './windowManager';

type PythonChild = ReturnType<typeof spawn>;

type AsrBridgeEvent =
  | { type: 'status'; status: string; [k: string]: unknown }
  | { type: 'error'; message: string; [k: string]: unknown }
  | { type: 'transcript.delta'; item_id?: string; delta: string }
  | { type: 'transcript.completed'; item_id?: string; transcript: string }
  | { type: string; [k: string]: unknown };

const findWorkspaceRoot = (startDir: string) => {
  let dir = startDir;
  for (let i = 0; i < 10; i++) {
    const hasPnpmWorkspace = fs.existsSync(
      path.join(dir, 'pnpm-workspace.yaml'),
    );
    const hasPackageJson = fs.existsSync(path.join(dir, 'package.json'));
    if (hasPnpmWorkspace && hasPackageJson) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) {
      break;
    }
    dir = parent;
  }
  return startDir;
};

const getVenvPythonPath = (workspaceRoot: string) => {
  const win = path.join(workspaceRoot, '.venv', 'Scripts', 'python.exe');
  const unix = path.join(workspaceRoot, '.venv', 'bin', 'python');

  if (process.platform === 'win32' && fs.existsSync(win)) {
    return win;
  }
  if (process.platform !== 'win32' && fs.existsSync(unix)) {
    return unix;
  }
  return null;
};

export class RealtimeAsrBridge {
  private child: PythonChild | null = null;
  private stdoutBuf = '';
  private sessionActive = false;

  private isChildRunning() {
    return (
      !!this.child && !this.child.killed && (this.child.exitCode ?? null) === null
    );
  }

  private getWorkspaceRoot() {
    return findWorkspaceRoot(__dirname);
  }

  private getScriptPath(workspaceRoot: string) {
    return path.join(workspaceRoot, 'asr', 'dashscope_realtime_asr_bridge.py');
  }

  private emitToRenderer(event: AsrBridgeEvent) {
    windowManager.broadcast('asr:event', event);
  }

  private ensureProcess() {
    if (this.isChildRunning()) {
      return this.child;
    }

    const workspaceRoot = this.getWorkspaceRoot();
    const scriptPath = this.getScriptPath(workspaceRoot);
    if (!fs.existsSync(scriptPath)) {
      this.emitToRenderer({
        type: 'error',
        message: `ASR bridge script not found: ${scriptPath}`,
      });
      return null;
    }

    dotenv.config({ path: path.join(workspaceRoot, '.env') });

    const pythonPath = getVenvPythonPath(workspaceRoot) ?? 'python';

    logger.info('[ASR] Spawning python bridge', {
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
      },
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => this.onStdout(chunk));
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      logger.error('[ASR] python stderr:', chunk);
    });

    child.on('error', (error) => {
      logger.error('[ASR] python process error', error);
      this.emitToRenderer({
        type: 'error',
        message: `ASR python process error: ${String(error)}`,
      });
    });

    child.on('exit', (code, signal) => {
      logger.info('[ASR] python process exited', { code, signal });
      this.child = null;
      this.sessionActive = false;
      this.emitToRenderer({
        type: 'status',
        status: 'python_exited',
        code,
        signal,
      });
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

      try {
        const event = JSON.parse(line) as AsrBridgeEvent;
        this.emitToRenderer(event);
      } catch (error) {
        logger.error('[ASR] Failed to parse python stdout line as JSON', {
          line,
          error,
        });
      }
    }
  }

  private sendCommand(cmd: unknown) {
    const child = this.ensureProcess();
    if (!child?.stdin || child.killed) {
      return;
    }

    try {
      const ok = child.stdin.write(`${JSON.stringify(cmd)}\n`);
      if (!ok) {
        logger.warn('[ASR] stdin backpressure; dropping');
      }
    } catch (error) {
      logger.error('[ASR] Failed to write to python stdin', error);
    }
  }

  startSession(config?: Record<string, unknown>) {
    // DashScope session.update cannot be safely reused across multiple start/stop cycles.
    // Always start from a fresh python process to avoid "session already started/finished" errors.
    this.dispose();
    this.sessionActive = true;
    this.sendCommand({ type: 'start', config: config ?? {} });
  }

  appendAudio(audioBase64: string) {
    if (!this.sessionActive) return;
    if (!audioBase64) return;
    this.sendCommand({ type: 'audio', audio: audioBase64 });
  }

  stopSession() {
    this.sessionActive = false;
    const child = this.child;
    if (!this.isChildRunning() || !child?.stdin) {
      return;
    }

    try {
      child.stdin.write(`${JSON.stringify({ type: 'stop' })}\n`);
    } catch (error) {
      logger.error('[ASR] Failed to stop python bridge', error);
    }

    // Fallback: ensure the process doesn't hang.
    setTimeout(() => {
      if (this.isChildRunning()) {
        this.dispose();
      }
    }, 1200);
  }

  dispose() {
    const child = this.child;
    this.child = null;
    this.sessionActive = false;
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

export const realtimeAsrBridge = new RealtimeAsrBridge();
