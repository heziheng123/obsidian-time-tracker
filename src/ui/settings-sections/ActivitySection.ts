import { Notice } from 'obsidian';
import { DataService } from '../../services/DataService';
import { globalEvents } from '../../utils/EventEmitter';

export class ActivitySection {
    private dataService: DataService;
    private onSettingsRefresh: () => void;

    constructor(dataService: DataService, onSettingsRefresh: () => void) {
        this.dataService = dataService;
        this.onSettingsRefresh = onSettingsRefresh;
    }

    async render(container: HTMLElement): Promise<void> {
        const activities = await this.dataService.getActivities();

        if (activities.length > 0) {
            const gridContainer = container.createDiv('tt-activity-grid');

            activities.forEach(activity => {
                const tag = gridContainer.createEl('span', {
                    text: activity,
                    cls: 'tt-activity-tag'
                });

                const deleteBtn = tag.createEl('span', { text: '×', cls: 'tt-activity-tag-delete' });

                deleteBtn.addEventListener('click', async (e) => {
                    e.stopPropagation();

                    const goals = await this.dataService.getGoals();
                    const relatedGoals = goals.filter(g => g.activity === activity);

                    if (relatedGoals.length > 0) {
                        const goalPeriods = relatedGoals.map(g => g.period === 'daily' ? '每日' : '每周').join('、');
                        new Notice(`⚠️ 活动 "${activity}" 关联了 ${relatedGoals.length} 个目标（${goalPeriods}），请先删除或修改相关目标`, 6000);
                        return;
                    }

                    await this.dataService.removeActivity(activity);
                    new Notice(`活动 "${activity}" 已删除`);
                    globalEvents.emit('data-updated');
                    this.onSettingsRefresh();
                });
            });
        }

        const addRow = container.createDiv('tt-activity-add-row');

        let newActivityName = '';

        const inputEl = addRow.createEl('input', {
            type: 'text',
            cls: 'tt-activity-input',
            attr: { placeholder: '输入新活动名称...' }
        });

        inputEl.addEventListener('input', (e) => {
            newActivityName = (e.target as HTMLInputElement).value;
        });

        const addBtn = addRow.createEl('button', { text: '+ 添加', cls: 'tt-activity-add-btn' });

        addBtn.addEventListener('click', async () => {
            if (newActivityName.trim()) {
                await this.dataService.addActivity(newActivityName.trim());
                new Notice(`✅ 活动 "${newActivityName}" 已添加`);
                globalEvents.emit('data-updated');
                this.onSettingsRefresh();
            }
        });
    }
}
