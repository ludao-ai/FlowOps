import { spawn } from 'child_process';
import * as readline from 'readline';

import { buildCodexArgs, isClaudeAliasModel } from './codexCommandBuilder';
import { mapCodexJsonLineToProviderEvents } from './codexEventMapper';
import type { ProviderAdapter, ProviderEvent, ProviderQueryInput } from './ProviderAdapter';

function logDebug(message: string, data?: unknown): void {
  if (process.env.NODE_ENV === 'test') {
    return;
  }
  try {
    if (data === undefined) {
      console.info(`[flowops][codex] ${message}`);
    } else {
      console.info(`[flowops][codex] ${message}`, data);
    }
  } catch {
    // no-op
  }
}

function logWarn(message: string, data?: unknown): void {
  if (process.env.NODE_ENV === 'test') {
    return;
  }
  try {
    if (data === undefined) {
      console.warn(`[flowops][codex] ${message}`);
    } else {
      console.warn(`[flowops][codex] ${message}`, data);
    }
  } catch {
    // no-op
  }
}

export class CodexProviderAdapter implements ProviderAdapter {
  id = 'codex' as const;

  async *query(input: ProviderQueryInput): AsyncGenerator<ProviderEvent> {
    const binary = input.cliPath || 'codex';
    const args = buildCodexArgs(input);

    logDebug('spawn', { binary, args, cwd: input.cwd, model: input.model });
    const child = spawn(binary, args, {
      env: input.env || process.env,
      cwd: input.cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    if (input.abortSignal) {
      input.abortSignal.addEventListener('abort', () => {
        child.kill('SIGTERM');
      }, { once: true });
    }

    let stderr = '';
    child.stderr?.on('data', (chunk) => {
      const text = String(chunk);
      stderr += text;
      logWarn('stderr', text.trim());
    });

    if (!child.stdout) {
      yield { type: 'error', content: 'Codex provider failed to capture stdout' };
      return;
    }

    const rl = readline.createInterface({ input: child.stdout });
    try {
      for await (const line of rl) {
        logDebug('stdout', line);
        for (const event of mapCodexJsonLineToProviderEvents(line)) {
          logDebug('mapped event', event);
          yield event;
        }
      }
    } finally {
      rl.close();
    }

    const exitCode = await new Promise<number | null>((resolve) => {
      child.once('exit', (code) => resolve(code));
      child.once('error', () => resolve(1));
    });

    if (exitCode !== 0) {
      const base = stderr.trim() || `Codex exited with code ${exitCode}`;
      const hint = isClaudeAliasModel(input.model)
        ? ' (ignored incompatible Claude model alias for Codex)'
        : '';
      const errorText = `${base}${hint}`;
      logWarn('process exit error', { exitCode, errorText });
      yield { type: 'error', content: errorText };
      return;
    }

    logDebug('process exit', { exitCode });
  }
}
