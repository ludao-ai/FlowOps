export class CodexSessionStore {
  private sessionId: string | null;

  constructor(initialSessionId?: string | null) {
    this.sessionId = initialSessionId?.trim() || null;
  }

  get(): string | null {
    return this.sessionId;
  }

  has(): boolean {
    return this.sessionId !== null;
  }

  set(sessionId?: string | null): string | null {
    const normalized = sessionId?.trim() || null;
    this.sessionId = normalized;
    return this.sessionId;
  }

  clear(): void {
    this.sessionId = null;
  }
}
