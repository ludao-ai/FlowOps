import type { ScheduledTask } from '../../core/types';
import { computeNextRunAt, isTaskDue } from './time';
import type { SchedulerQueueLike, SchedulerTaskStore } from './types';

interface SchedulerEngineOptions {
  store: SchedulerTaskStore;
  queue: SchedulerQueueLike;
  runTask?: (task: ScheduledTask) => Promise<void>;
  onLog?: (message: string) => void;
  now?: () => number;
  intervalMs?: number;
}

export class SchedulerEngine {
  private readonly store: SchedulerTaskStore;
  private readonly queue: SchedulerQueueLike;
  private readonly runTask: (task: ScheduledTask) => Promise<void>;
  private readonly onLog: (message: string) => void;
  private readonly now: () => number;
  private readonly intervalMs: number;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(options: SchedulerEngineOptions) {
    this.store = options.store;
    this.queue = options.queue;
    this.runTask = options.runTask ?? (async () => {});
    this.onLog = options.onLog ?? (() => {});
    this.now = options.now ?? (() => Date.now());
    this.intervalMs = options.intervalMs ?? 30_000;
  }

  start(): void {
    if (this.timer) {
      return;
    }
    void this.tick();
    this.timer = setInterval(() => {
      void this.tick();
    }, this.intervalMs);
  }

  stop(): void {
    if (!this.timer) {
      return;
    }
    clearInterval(this.timer);
    this.timer = null;
  }

  async tick(): Promise<void> {
    const nowMs = this.now();
    const tasks = this.store.getTasks();
    this.onLog(`心跳检查：${new Date(nowMs).toLocaleTimeString()}，任务数 ${tasks.length}`);

    let dueCount = 0;
    for (const task of tasks) {
      if (task.status !== 'active') {
        continue;
      }

      const nextRunAt = this.resolveNextRunAt(task, nowMs);
      if (nextRunAt !== task.nextRunAt) {
        task.nextRunAt = nextRunAt;
        task.updatedAt = nowMs;
        await this.store.updateTask(task);
      }

      if (!isTaskDue(task, nowMs)) {
        continue;
      }

      const latenessMs = nowMs - task.nextRunAt;
      const maxLatenessMs = Math.max(this.intervalMs * 2, 90_000);
      if (latenessMs > maxLatenessMs) {
        task.nextRunAt = computeNextRunAt(task, nowMs);
        task.updatedAt = nowMs;
        await this.store.updateTask(task);
        this.onLog(`跳过过期任务：${task.title}`);
        continue;
      }

      dueCount++;
      this.onLog(`触发任务：${task.title}`);
      this.queue.enqueue({
        taskId: task.id,
        triggerAt: nowMs,
        run: async () => {
          try {
            await this.runTask(task);
            task.lastResult = 'success';
            task.lastError = undefined;
            this.onLog(`执行成功：${task.title}`);
          } catch (error) {
            task.lastResult = 'failed';
            task.lastError = error instanceof Error ? error.message : 'Unknown error';
            this.onLog(`执行失败：${task.title} - ${task.lastError}`);
            throw error;
          } finally {
            task.updatedAt = this.now();
            await this.store.updateTask(task);
          }
        },
      });

      task.lastRunAt = nowMs;
      task.nextRunAt = computeNextRunAt(task, nowMs);
      task.updatedAt = nowMs;
      await this.store.updateTask(task);
    }

    this.onLog(`本次检查结束：命中 ${dueCount} 个任务`);
  }

  private resolveNextRunAt(task: ScheduledTask, nowMs: number): number {
    if (typeof task.nextRunAt === 'number') {
      return task.nextRunAt;
    }
    return computeNextRunAt(task, nowMs);
  }
}
