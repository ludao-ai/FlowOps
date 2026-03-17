import { setIcon } from 'obsidian';

import type { ScheduledTask, TaskSchedule } from '../../../core/types';
import type FlowopsPlugin from '../../../main';

function formatSchedule(schedule: TaskSchedule): string {
  return `每天 ${schedule.time}`;
}

export class SchedulerPanel {
  private containerEl: HTMLElement | null = null;
  private visible = false;
  private editingTaskId: string | null = null;
  private deleteConfirmTaskId: string | null = null;

  constructor(
    private plugin: FlowopsPlugin,
    private parentEl: HTMLElement
  ) {}

  toggle(): void {
    if (this.visible) {
      this.hide();
      return;
    }
    this.show();
  }

  show(): void {
    if (!this.containerEl) {
      this.containerEl = this.parentEl.createDiv({ cls: 'flowops-scheduler-panel' });
      this.containerEl.addEventListener('click', (event) => event.stopPropagation());
    }
    this.containerEl.empty();
    this.render();
    this.containerEl.addClass('visible');
    this.visible = true;
  }

  hide(): void {
    this.containerEl?.removeClass('visible');
    this.visible = false;
  }

  destroy(): void {
    this.containerEl?.remove();
    this.containerEl = null;
    this.visible = false;
  }

  private render(): void {
    if (!this.containerEl) {
      return;
    }

    const header = this.containerEl.createDiv({ cls: 'flowops-scheduler-panel-header' });
    header.createSpan({ text: '定时任务', cls: 'flowops-scheduler-panel-title' });
    const addBtn = header.createEl('button', { cls: 'flowops-scheduler-panel-add', text: '新建' });
    addBtn.addEventListener('click', () => {
      this.startCreateTask();
    });

    this.renderEditorForm();

    const tasks = this.plugin.getScheduledTasks();
    if (tasks.length === 0) {
      this.containerEl.createDiv({
        cls: 'flowops-scheduler-panel-empty',
        text: '暂无任务',
      });
    } else {
      const list = this.containerEl.createDiv({ cls: 'flowops-scheduler-panel-list' });
      for (const task of tasks) {
        const row = list.createDiv({ cls: 'flowops-scheduler-panel-item' });
        row.createDiv({ cls: 'flowops-scheduler-panel-item-title', text: task.title });
        row.createDiv({
          cls: 'flowops-scheduler-panel-item-meta',
          text: `${formatSchedule(task.schedule)} · ${task.status === 'active' ? '启用' : '暂停'}`,
        });

        const actions = row.createDiv({ cls: 'flowops-scheduler-panel-item-actions' });

        const runNowBtn = actions.createDiv({ cls: 'flowops-scheduler-action' });
        setIcon(runNowBtn, 'play');
        runNowBtn.setAttribute('aria-label', '立刻触发');
        runNowBtn.addEventListener('click', () => {
          void this.handleRunTaskNow(task);
        });

        const toggleBtn = actions.createDiv({ cls: 'flowops-scheduler-action' });
        setIcon(toggleBtn, task.status === 'active' ? 'pause' : 'play');
        toggleBtn.setAttribute('aria-label', task.status === 'active' ? '暂停任务' : '启用任务');
        toggleBtn.addEventListener('click', () => {
          void this.handleToggleTask(task);
        });

        const editBtn = actions.createDiv({ cls: 'flowops-scheduler-action' });
        setIcon(editBtn, 'pencil');
        editBtn.setAttribute('aria-label', '编辑任务');
        editBtn.addEventListener('click', () => {
          this.startEditTask(task);
        });

        const delBtn = actions.createDiv({ cls: 'flowops-scheduler-action' });
        setIcon(delBtn, 'trash');
        delBtn.setAttribute('aria-label', '删除任务');
        delBtn.addEventListener('click', () => {
          void this.handleDeleteTask(task);
        });

        if (this.deleteConfirmTaskId === task.id) {
          row.createDiv({
            cls: 'flowops-scheduler-panel-item-meta',
            text: '再次点击删除图标以确认删除',
          });
        }
      }
    }

    this.renderLogs();
  }

  private renderLogs(): void {
    if (!this.containerEl) {
      return;
    }

    const logs = this.plugin.getSchedulerLogs();
    const section = this.containerEl.createDiv({ cls: 'flowops-scheduler-log-section' });
    section.createDiv({ cls: 'flowops-scheduler-log-title', text: '调度日志' });
    const list = section.createDiv({ cls: 'flowops-scheduler-log-list' });

    if (logs.length === 0) {
      list.createDiv({ cls: 'flowops-scheduler-log-line', text: '暂无日志' });
      return;
    }

    const recentLogs = logs.slice(-12);
    for (const line of recentLogs) {
      list.createDiv({ cls: 'flowops-scheduler-log-line', text: line });
    }
  }

  private renderEditorForm(): void {
    if (!this.containerEl || !this.editingTaskId) {
      return;
    }

    const existing = this.editingTaskId === '__new__'
      ? null
      : this.plugin.getScheduledTasks().find((task) => task.id === this.editingTaskId) || null;
    const defaultSchedule = existing?.schedule ?? { frequency: 'daily' as const, time: '19:00' };

    const form = this.containerEl.createDiv({ cls: 'flowops-scheduler-form' });
    form.createDiv({ cls: 'flowops-scheduler-form-title', text: existing ? '编辑任务' : '新建任务' });

    const titleInput = form.createEl('input', { cls: 'flowops-scheduler-input' });
    titleInput.placeholder = '任务名称';
    titleInput.value = existing?.title ?? '';

    const promptInput = form.createEl('textarea', { cls: 'flowops-scheduler-textarea' });
    promptInput.placeholder = '任务提示词';
    promptInput.value = existing?.prompt ?? '';

    const frequencySelect = form.createEl('select', { cls: 'flowops-scheduler-select' });
    const optionDaily = frequencySelect.createEl('option', { text: '每天' });
    optionDaily.value = 'daily';
    frequencySelect.value = 'daily';

    const timeInput = form.createEl('input', { cls: 'flowops-scheduler-input' });
    timeInput.type = 'time';
    timeInput.value = defaultSchedule.time;

    const statusRow = form.createDiv({ cls: 'flowops-scheduler-checkbox-row' });
    const activeInput = statusRow.createEl('input');
    activeInput.type = 'checkbox';
    activeInput.checked = (existing?.status ?? 'active') === 'active';
    statusRow.createSpan({ text: '启用任务' });

    const actions = form.createDiv({ cls: 'flowops-scheduler-form-actions' });
    const cancelBtn = actions.createEl('button', { cls: 'flowops-scheduler-panel-add', text: '取消' });
    cancelBtn.addEventListener('click', () => {
      this.editingTaskId = null;
      this.show();
    });

    const saveBtn = actions.createEl('button', { cls: 'flowops-scheduler-panel-add', text: '保存' });
    saveBtn.addEventListener('click', () => {
      void this.saveTaskFromForm({
        existing,
        title: titleInput.value,
        prompt: promptInput.value,
        time: timeInput.value,
        active: activeInput.checked,
      });
    });
  }

  private startCreateTask(): void {
    this.editingTaskId = '__new__';
    this.show();
  }

  private startEditTask(task: ScheduledTask): void {
    this.editingTaskId = task.id;
    this.show();
  }

  private async saveTaskFromForm(input: {
    existing: ScheduledTask | null;
    title: string;
    prompt: string;
    time: string;
    active: boolean;
  }): Promise<void> {
    const title = input.title.trim();
    const prompt = input.prompt.trim();
    if (!title || !prompt) {
      return;
    }

    const schedule: TaskSchedule = {
      frequency: 'daily',
      time: input.time || '19:00',
    };

    const now = Date.now();
    const task: ScheduledTask = {
      id: input.existing?.id ?? `task-${now}-${Math.random().toString(36).slice(2, 8)}`,
      title,
      prompt,
      status: input.active ? 'active' : 'paused',
      catchUpEnabled: false,
      schedule,
      createdAt: input.existing?.createdAt ?? now,
      updatedAt: now,
      lastRunAt: input.existing?.lastRunAt,
      // Recompute next trigger from the newly saved schedule.
      nextRunAt: undefined,
      lastResult: input.existing?.lastResult,
      lastError: input.existing?.lastError,
    };

    await this.plugin.upsertScheduledTask(task);
    this.editingTaskId = null;
    this.show();
  }

  private async handleDeleteTask(task: ScheduledTask): Promise<void> {
    if (this.deleteConfirmTaskId !== task.id) {
      this.deleteConfirmTaskId = task.id;
      this.show();
      return;
    }
    this.deleteConfirmTaskId = null;
    await this.plugin.deleteScheduledTask(task.id);
    this.show();
  }

  private async handleToggleTask(task: ScheduledTask): Promise<void> {
    const nextStatus = task.status === 'active' ? 'paused' : 'active';
    await this.plugin.setScheduledTaskStatus(task.id, nextStatus);
    this.show();
  }

  private async handleRunTaskNow(task: ScheduledTask): Promise<void> {
    await this.plugin.triggerScheduledTaskNow(task.id);
    this.show();
  }
}
