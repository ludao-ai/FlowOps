import type { ScheduledTask } from '../../core/types';
import type FlowopsPlugin from '../../main';

export class SchedulerExecutor {
  constructor(private plugin: FlowopsPlugin) {}

  async executeTask(task: ScheduledTask): Promise<void> {
    if (!this.plugin.getView()) {
      await this.plugin.activateView();
    }

    const view = this.plugin.getView();
    const tabManager = view?.getTabManager();
    if (!tabManager) {
      throw new Error('No active FlowOps view for scheduler execution');
    }

    const schedulerTab = await tabManager.ensureSchedulerTab();
    if (!schedulerTab?.controllers.inputController) {
      throw new Error('Scheduler tab is unavailable');
    }

    await this.plugin.setSchedulerTabId(schedulerTab.id);

    await schedulerTab.controllers.inputController.sendMessage({
      content: task.prompt,
    });
  }
}
