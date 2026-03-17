import type { ScheduledTask } from '../../core/types';

function parseTime(time: string): { hours: number; minutes: number } {
  const match = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  if (!match) {
    return { hours: 0, minutes: 0 };
  }

  const hours = Math.max(0, Math.min(23, Number(match[1])));
  const minutes = Math.max(0, Math.min(59, Number(match[2])));
  return { hours, minutes };
}

function setClock(date: Date, time: string): Date {
  const { hours, minutes } = parseTime(time);
  const next = new Date(date.getTime());
  next.setHours(hours, minutes, 0, 0);
  return next;
}

function clampDayOfMonth(year: number, monthZeroBased: number, dayOfMonth: number): number {
  const lastDay = new Date(year, monthZeroBased + 1, 0).getDate();
  const day = Number.isFinite(dayOfMonth) ? dayOfMonth : 1;
  return Math.max(1, Math.min(lastDay, day));
}

export function computeNextRunAt(task: ScheduledTask, nowMs: number = Date.now()): number {
  const now = new Date(nowMs);
  const { schedule } = task;

  if (schedule.frequency === 'daily') {
    const candidate = setClock(now, schedule.time);
    if (candidate.getTime() <= nowMs) {
      candidate.setDate(candidate.getDate() + 1);
    }
    return candidate.getTime();
  }

  if (schedule.frequency === 'weekly') {
    const targetDay = typeof schedule.weekday === 'number' ? schedule.weekday : 0;
    const candidate = setClock(now, schedule.time);
    let diff = targetDay - candidate.getDay();
    if (diff < 0 || (diff === 0 && candidate.getTime() <= nowMs)) {
      diff += 7;
    }
    candidate.setDate(candidate.getDate() + diff);
    return candidate.getTime();
  }

  if (schedule.frequency === 'monthly') {
    const year = now.getFullYear();
    const month = now.getMonth();
    const desiredDay = typeof schedule.dayOfMonth === 'number' ? schedule.dayOfMonth : 1;

    const thisMonthDay = clampDayOfMonth(year, month, desiredDay);
    const thisMonth = setClock(new Date(year, month, thisMonthDay), schedule.time);
    if (thisMonth.getTime() > nowMs) {
      return thisMonth.getTime();
    }

    const nextMonthDate = new Date(year, month + 1, 1);
    const nextMonthDay = clampDayOfMonth(
      nextMonthDate.getFullYear(),
      nextMonthDate.getMonth(),
      desiredDay
    );
    return setClock(
      new Date(nextMonthDate.getFullYear(), nextMonthDate.getMonth(), nextMonthDay),
      schedule.time
    ).getTime();
  }

  const desiredMonth = typeof schedule.month === 'number' ? schedule.month : 1;
  const desiredDay = typeof schedule.dayOfMonth === 'number' ? schedule.dayOfMonth : 1;
  const monthZeroBased = Math.max(1, Math.min(12, desiredMonth)) - 1;
  const thisYearDay = clampDayOfMonth(now.getFullYear(), monthZeroBased, desiredDay);
  const thisYear = setClock(new Date(now.getFullYear(), monthZeroBased, thisYearDay), schedule.time);
  if (thisYear.getTime() > nowMs) {
    return thisYear.getTime();
  }

  const nextYear = now.getFullYear() + 1;
  const nextYearDay = clampDayOfMonth(nextYear, monthZeroBased, desiredDay);
  return setClock(new Date(nextYear, monthZeroBased, nextYearDay), schedule.time).getTime();
}

export function isTaskDue(task: ScheduledTask, nowMs: number): boolean {
  return typeof task.nextRunAt === 'number' && task.nextRunAt <= nowMs;
}
