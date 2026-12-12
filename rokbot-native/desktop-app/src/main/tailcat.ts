import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

export interface TailcatOptions {
  binaryPath?: string;
  stateDir: string;
  extraArgs?: string[];
}

export type TailcatState = 'skipped' | 'stopped' | 'starting' | 'running' | 'error';

/**
 * Optional Tailcat sidecar process manager.
 * If no binary path is configured or the binary does not exist on disk, it silently stays in `skipped`.
 */
export class TailcatManager {
  private readonly binaryPath?: string;
  private readonly stateDir: string;
  private readonly extraArgs: string[];
  private proc: ChildProcess | null = null;
  private state: TailcatState = 'stopped';
  private lastError: string | undefined;

  constructor(options: TailcatOptions) {
    this.binaryPath = options.binaryPath?.trim() || undefined;
    this.stateDir = options.stateDir;
    this.extraArgs = options.extraArgs ?? [];
  }

  getStatus(): { state: TailcatState; binaryPath?: string; pid?: number; error?: string } {
    return {
      state: this.state,
      binaryPath: this.binaryPath,
      pid: this.proc?.pid,
      error: this.lastError,
    };
  }

  async start(): Promise<TailcatState> {
    if (!this.binaryPath) {
      this.state = 'skipped';
      return this.state;
    }

    const resolved = path.resolve(this.binaryPath);
    try {
      await fs.access(resolved);
    } catch {
      this.state = 'skipped';
      return this.state;
    }

    await fs.mkdir(this.stateDir, { recursive: true, mode: 0o700 });
    this.state = 'starting';
    this.lastError = undefined;

    const child = spawn(resolved, ['--state-dir', this.stateDir, ...this.extraArgs], {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    this.proc = child;

    child.once('spawn', () => {
      if (this.proc === child) {
        this.state = 'running';
      }
    });

    child.once('error', (err) => {
      this.lastError = err.message;
      this.state = 'error';
      if (this.proc === child) this.proc = null;
    });

    child.once('exit', (code) => {
      if (this.proc === child) {
        this.proc = null;
        if (this.state !== 'stopped') {
          this.state = code === 0 || code === null ? 'stopped' : 'error';
        }
      }
    });

    return this.state;
  }

  async stop(): Promise<void> {
    const child = this.proc;
    this.state = 'stopped';
    this.proc = null;
    if (!child) return;

    await new Promise<void>((resolve) => {
      const killTimer = setTimeout(() => {
        try {
          child.kill('SIGKILL');
        } catch {
          // ignore
        }
        resolve();
      }, 2000);

      child.once('exit', () => {
        clearTimeout(killTimer);
        resolve();
      });

      try {
        child.kill('SIGTERM');
      } catch {
        clearTimeout(killTimer);
        resolve();
      }
    });
  }
}
