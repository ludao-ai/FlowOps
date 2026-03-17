import type { TaskRunRequest } from './types';

export class SchedulerQueue {
  private queue: TaskRunRequest[] = [];
  private running = false;
  private idleResolvers: Array<() => void> = [];

  enqueue(request: TaskRunRequest): void {
    this.queue.push(request);
    void this.drain();
  }

  cancelPending(taskId: string): void {
    this.queue = this.queue.filter((request) => request.taskId !== taskId);
  }

  async waitForIdle(): Promise<void> {
    if (!this.running && this.queue.length === 0) {
      return;
    }
    await new Promise<void>((resolve) => {
      this.idleResolvers.push(resolve);
    });
  }

  private async drain(): Promise<void> {
    if (this.running) {
      return;
    }

    this.running = true;
    try {
      while (this.queue.length > 0) {
        const request = this.queue.shift();
        if (!request) {
          continue;
        }
        try {
          await request.run();
        } catch {
          // Keep queue alive when one task fails.
        }
      }
    } finally {
      this.running = false;
      const resolvers = this.idleResolvers.splice(0, this.idleResolvers.length);
      for (const resolve of resolvers) {
        resolve();
      }
    }
  }
}
