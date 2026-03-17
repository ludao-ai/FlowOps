import * as fs from 'fs';
import * as path from 'path';

import { parseEnvironmentVariables } from './env';
import { expandHomePath, parsePathEntries } from './path';

function isFilePath(filePath: string): boolean {
  try {
    if (!fs.existsSync(filePath)) {
      return false;
    }
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function findCodexInPath(pathValue?: string): string | null {
  const entries = parsePathEntries(pathValue);
  const executableNames = process.platform === 'win32' ? ['codex.exe', 'codex'] : ['codex'];

  for (const entry of entries) {
    for (const name of executableNames) {
      const candidate = path.join(entry, name);
      if (isFilePath(candidate)) {
        return candidate;
      }
    }
  }

  return null;
}

export function resolveCodexCliPath(codexCliPath: string | undefined, envText: string): string | null {
  const trimmedPath = (codexCliPath ?? '').trim();
  if (trimmedPath) {
    const expanded = expandHomePath(trimmedPath);
    if (isFilePath(expanded)) {
      return expanded;
    }
  }

  const customEnv = parseEnvironmentVariables(envText || '');
  const fromPath = findCodexInPath(customEnv.PATH ?? process.env.PATH);
  if (fromPath) {
    return fromPath;
  }

  if (process.platform === 'darwin') {
    const appCandidate = '/Applications/Codex.app/Contents/Resources/codex';
    if (isFilePath(appCandidate)) {
      return appCandidate;
    }
  }

  return null;
}

export class CodexCliResolver {
  private resolvedPath: string | null = null;
  private lastConfiguredPath = '';
  private lastEnvText = '';

  resolve(configuredPath: string | undefined, envText: string): string | null {
    const normalizedPath = (configuredPath ?? '').trim();
    const normalizedEnv = envText ?? '';

    if (
      this.resolvedPath !== null &&
      normalizedPath === this.lastConfiguredPath &&
      normalizedEnv === this.lastEnvText
    ) {
      return this.resolvedPath;
    }

    this.lastConfiguredPath = normalizedPath;
    this.lastEnvText = normalizedEnv;
    this.resolvedPath = resolveCodexCliPath(normalizedPath, normalizedEnv);
    return this.resolvedPath;
  }

  reset(): void {
    this.resolvedPath = null;
    this.lastConfiguredPath = '';
    this.lastEnvText = '';
  }
}
