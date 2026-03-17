import type { ScheduledTask } from '../../core/types';

export interface TaskRunRequest {
  taskId: string;
  triggerAt: number;
  run: () => Promise<void>;
}

export interface SchedulerQueueLike {
  enqueue(request: TaskRunRequest): void;
}

export interface SchedulerTaskStore {
  getTasks(): ScheduledTask[];
  updateTask(task: ScheduledTask): Promise<void>;
}
