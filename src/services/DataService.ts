import { App, TFile, normalizePath } from 'obsidian';
import { TimeEntry, TimeTrackerData, DEFAULT_ACTIVITIES, BreakdownItem, ArchiveInfo, ArchiveData, DayNote, GoalConfig, TrashItem } from '../models/TimeEntry';
import { globalEvents } from '../utils/EventEmitter';
import { DateUtils } from '../utils/DateUtils';

export class DataService {
    private app: App;
    private dataFilePath: string;
    private cachedData: TimeTrackerData | null = null;
    private lastModified: number = 0;
    private cacheVersion: number = 0;  // 缓存版本号，用于追踪缓存状态
    private isSaving: boolean = false;
    private saveQueue: Array<{ data: TimeTrackerData; changedEntry?: { date: string; activity: string }; silent?: boolean }> = [];
    
    // ✅ 新增：缓存过期策略
    private static readonly CACHE_TTL_MS = 5 * 60 * 1000;  // 缓存有效期：5 分钟
    private lastCacheTime: number = 0;  // 上次缓存时间

    constructor(app: App, dataFilePath: string = 'time-tracker-data.json') {
        this.app = app;
        this.dataFilePath = normalizePath(dataFilePath);
    }
    
    /**
     * ✅ 检查缓存是否过期
     */
    private isCacheExpired(): boolean {
        const now = Date.now();
        const age = now - this.lastCacheTime;
        
        if (age > DataService.CACHE_TTL_MS) {
            console.log(`DataService: Cache expired (age=${Math.round(age/1000)}s)`);
            return true;
        }
        
        return false;
    }
    
    /**
     * ✅ 强制刷新缓存（供外部调用）
     */
    forceRefreshCache(): void {
        console.log('DataService: Force refreshing cache');
        this.cachedData = null;
        this.lastModified = 0;
        this.lastCacheTime = 0;
        this.cacheVersion++;
    }

    async loadData(): Promise<TimeTrackerData> {
        try {
            const file = this.app.vault.getAbstractFileByPath(this.dataFilePath);
            
            if (file instanceof TFile) {
                // 检查文件是否被修改
                const currentModified = file.stat.mtime;
                
                // ✅ 增强缓存策略：检查文件修改 + 缓存过期（TTL）
                if (this.cachedData && 
                    currentModified === this.lastModified && 
                    !this.isCacheExpired()) {
                    
                    // 缓存有效，直接返回
                    return this.cachedData;
                }
                
                const content = await this.app.vault.read(file);
                const data = JSON.parse(content) as TimeTrackerData;
                
                // 确保数据完整性
                if (!data.activities || data.activities.length === 0) {
                    data.activities = [...DEFAULT_ACTIVITIES];
                }
                if (!data.entries) {
                    data.entries = [];
                }
                
                // ===== 向后兼容性处理 =====
                // 为旧数据自动补充缺失字段
                data.entries = this.migrateLegacyEntries(data.entries);
                
                // 确保全局标签池存在
                if (!data.tags) {
                    data.tags = [];
                }
                
                // ✅ 确保 dayNotes 字段存在（向后兼容）
                if (!data.dayNotes) {
                    data.dayNotes = [];
                }
                
                if (!data.goals) {
                    data.goals = [];
                }
                
                // 同步全局标签池（从所有 breakdown 记录中提取）
                data.tags = this.syncGlobalTags(data);
                
                // 更新缓存（增加版本号 + 记录时间戳）
                this.cachedData = data;
                this.lastModified = currentModified;
                this.lastCacheTime = Date.now();  // ✅ 记录缓存时间
                this.cacheVersion++;
                
                console.log(`DataService: Cache updated (version=${this.cacheVersion}, modified=${currentModified}, TTL=5min)`);
                
                return data;
            }
        } catch (error) {
            console.log('No existing data file, creating new one');
        }

        // 返回默认数据
        const defaultData: TimeTrackerData = {
            entries: [],
            activities: [...DEFAULT_ACTIVITIES],
            tags: []
        };
        
        // 更新缓存
        this.cachedData = defaultData;
        
        return defaultData;
    }

    /**
     * 迁移旧数据格式，为缺失字段提供默认值
     * 确保向后兼容性
     */
    private migrateLegacyEntries(entries: TimeEntry[]): TimeEntry[] {
        return entries.map(entry => ({
            ...entry,
            // 如果没有 type 字段，根据是否有 breakdown 判断
            type: entry.type || (entry.breakdown && entry.breakdown.length > 0 ? 'breakdown' : 'simple'),
            // 如果没有 tags 字段，设为空数组
            tags: entry.tags || [],
            // 如果没有 breakdown 字段，设为 undefined
            breakdown: entry.breakdown || undefined,
            timestamp: entry.timestamp || Date.now()
        }));
    }

    /**
     * 同步全局标签池：从所有 breakdown 记录中提取唯一标签
     */
    private syncGlobalTags(data: TimeTrackerData): string[] {
        const tagSet = new Set<string>();
        
        if (data.tags && Array.isArray(data.tags)) {
            for (const tag of data.tags) {
                tagSet.add(tag);
            }
        }
        
        for (const entry of data.entries) {
            if (entry.breakdown && Array.isArray(entry.breakdown)) {
                for (const item of entry.breakdown) {
                    if (item.tag) {
                        tagSet.add(item.tag);
                    }
                }
            }
        }
        
        for (const entry of data.entries) {
            if (entry.tags && Array.isArray(entry.tags)) {
                for (const tag of entry.tags) {
                    tagSet.add(tag);
                }
            }
        }
        
        return Array.from(tagSet).sort();
    }

    async saveData(data: TimeTrackerData, changedEntry?: { date: string; activity: string }, silent?: boolean): Promise<void> {
        this.saveQueue.push({ data, changedEntry, silent });
        
        if (this.isSaving) {
            return;
        }
        
        await this.processSaveQueue();
    }

    private async processSaveQueue(): Promise<void> {
        if (this.isSaving || this.saveQueue.length === 0) return;
        
        this.isSaving = true;
        
        try {
            const allItems = [...this.saveQueue];
            this.saveQueue = [];
            
            const lastItem = allItems[allItems.length - 1];
            const { data } = lastItem;
            const changedEntries = allItems
                .map(item => item.changedEntry)
                .filter((e): e is { date: string; activity: string } => e !== undefined);
            
            data.tags = this.syncGlobalTags(data);
            
            const content = JSON.stringify(data, null, 2);
            const file = this.app.vault.getAbstractFileByPath(this.dataFilePath);

            if (file instanceof TFile) {
                await this.app.vault.modify(file, content);
            } else {
                await this.app.vault.create(this.dataFilePath, content);
            }
            
            this.cachedData = data;
            this.cacheVersion++;
            this.lastCacheTime = Date.now();
            
            const updatedFile = this.app.vault.getAbstractFileByPath(this.dataFilePath);
            if (updatedFile instanceof TFile) {
                this.lastModified = updatedFile.stat.mtime;
            }
            
            if (changedEntries.length > 0) {
                changedEntries.forEach(entry => {
                    console.log(`DataService: Changed entry: ${entry.date}/${entry.activity}`);
                });
            }
            
            const hasNonSilent = allItems.some(item => !item.silent);

            if (hasNonSilent) {
                queueMicrotask(() => {
                    console.log(`DataService: Emitting data-updated event (${changedEntries.length} changed entries)`);
                    if (changedEntries.length === 1) {
                        globalEvents.emit('data-updated', changedEntries[0]);
                    } else if (changedEntries.length > 1) {
                        globalEvents.emit('data-updated', { batch: true, entries: changedEntries });
                    } else {
                        globalEvents.emit('data-updated', undefined);
                    }
                });
            }
        } catch (error) {
            console.error('DataService: Error saving data:', error);
            this.clearCache();
            throw error;
        } finally {
            this.isSaving = false;
            
            if (this.saveQueue.length > 0) {
                await this.processSaveQueue();
            }
        }
    }

    async addEntry(entry: TimeEntry): Promise<void> {
        const data = await this.loadData();
        
        if (entry.type === 'breakdown' && entry.breakdown && entry.breakdown.length > 0) {
            entry.breakdown = this.mergeBreakdownTags(entry.breakdown);
            entry.duration = entry.breakdown.reduce((sum, item) => sum + item.duration, 0);
        }
        
        if (!entry.type) {
            entry.type = (entry.breakdown && entry.breakdown.length > 0) ? 'breakdown' : 'simple';
        }
        
        const existingEntryIndex = data.entries.findIndex(
            e => e.date === entry.date && e.activity === entry.activity
        );
        
        if (existingEntryIndex !== -1) {
            const existingEntry = data.entries[existingEntryIndex];
            if (entry.timestamp && existingEntry.timestamp && existingEntry.timestamp > entry.timestamp) {
                throw new Error(
                    `冲突检测：${entry.date}/${entry.activity} 已被更新（现有版本较新）。` +
                    `请刷新数据后重试。`
                );
            }
            entry.timestamp = Date.now();
            data.entries[existingEntryIndex] = entry;
            console.log(`DataService: Updated existing entry: ${entry.date}/${entry.activity} (${entry.type})`);
        } else {
            entry.timestamp = Date.now();
            data.entries.push(entry);
            console.log(`DataService: Added new entry: ${entry.date}/${entry.activity} (${entry.type})`);
        }
        
        await this.saveData(data, { date: entry.date, activity: entry.activity });
    }

    /**
     * 专门用于添加分解记录的方法（带完整验证）
     */
    async addBreakdownEntry(entry: TimeEntry): Promise<void> {
        // 验证 breakdown 结构
        if (!entry.breakdown || entry.breakdown.length === 0) {
            throw new Error('分解记录必须包含至少一个子项');
        }
        
        // 验证每个子项的有效性
        for (const item of entry.breakdown) {
            if (!item.tag || item.tag.trim() === '') {
                throw new Error('子项标签不能为空');
            }
            if (!item.duration || item.duration <= 0) {
                throw new Error(`子项 "${item.tag}" 的时长必须大于 0`);
            }
        }
        
        // 设置类型和计算总时长
        entry.type = 'breakdown';
        entry.breakdown = this.mergeBreakdownTags(entry.breakdown);
        entry.duration = entry.breakdown.reduce((sum, item) => sum + item.duration, 0);
        
        // 使用通用的 addEntry 方法保存
        await this.addEntry(entry);
    }

    /**
     * 合并 breakdown 中重复的标签（决策 3：允许重复，后台合并）
     */
    mergeBreakdownTags(breakdown: BreakdownItem[]): BreakdownItem[] {
        const tagMap = new Map<string, BreakdownItem>();
        
        for (const item of breakdown) {
            const existingTag = tagMap.get(item.tag);
            if (existingTag) {
                existingTag.duration += item.duration;
                if (item.note && !existingTag.note) {
                    existingTag.note = item.note;
                }
            } else {
                tagMap.set(item.tag, { ...item });
            }
        }
        
        return Array.from(tagMap.values());
    }

    async addActivity(activity: string): Promise<void> {
        const data = await this.loadData();
        
        if (!data.activities.includes(activity)) {
            data.activities.push(activity);
            await this.saveData(data, undefined, true);
        }
    }

    async removeActivity(activity: string): Promise<void> {
        const data = await this.loadData();
        data.activities = data.activities.filter(a => a !== activity);
        await this.saveData(data, undefined, true);
    }

    async getActivities(): Promise<string[]> {
        const data = await this.loadData();
        return data.activities;
    }

    async getEntries(): Promise<TimeEntry[]> {
        const data = await this.loadData();
        return data.entries;
    }

    /**
     * 按标签查询记录（仅返回 breakdown 类型的记录中的匹配项）
     * 决策 1：忽略 simple 记录的标签
     */
    async getEntriesByTag(tag: string): Promise<TimeEntry[]> {
        const data = await this.loadData();
        
        return data.entries.filter(entry => {
            if (entry.type === 'breakdown' && entry.breakdown) {
                return entry.breakdown.some(item => item.tag === tag);
            }
            if (entry.tags && Array.isArray(entry.tags)) {
                return entry.tags.includes(tag);
            }
            return false;
        });
    }

    /**
     * 获取所有使用过的标签（从全局标签池读取）
     */
    async getAllTags(): Promise<string[]> {
        const data = await this.loadData();
        return data.tags || [];
    }

    /**
     * 添加标签到全局池
     */
    async addTag(tag: string): Promise<void> {
        const normalizedTag = tag.startsWith('#') ? tag : `#${tag}`;
        const data = await this.loadData();
        
        if (!data.tags) {
            data.tags = [];
        }
        
        if (!data.tags.includes(normalizedTag)) {
            data.tags.push(normalizedTag);
            data.tags.sort();
            await this.saveData(data, undefined, true);
        }
    }

    /**
     * 从全局池移除标签（如果没有任何记录使用它）
     */
    async removeTag(tag: string): Promise<void> {
        const normalizedTag = tag.startsWith('#') ? tag : `#${tag}`;
        const data = await this.loadData();
        
        const isInUse = data.entries.some(entry => 
            (entry.breakdown && entry.breakdown.some(item => item.tag === normalizedTag)) ||
            (entry.tags && entry.tags.includes(normalizedTag))
        );
        
        if (isInUse) {
            throw new Error(`无法删除标签 "${normalizedTag}"：仍有记录在使用此标签`);
        }
        
        data.tags = data.tags.filter(t => t !== normalizedTag);
        await this.saveData(data, undefined, true);
    }

    /**
     * 获取标签统计数据（用于图表展示）
     * 返回每个标签在不同日期的总时长
     */
    async getTagStats(dateRange?: { start: string; end: string }): Promise<Map<string, Map<string, number>>> {
        const data = await this.loadData();
        const stats = new Map<string, Map<string, number>>(); // tag -> (date -> duration)
        
        for (const entry of data.entries) {
            // 日期范围过滤
            if (dateRange) {
                if (entry.date < dateRange.start || entry.date > dateRange.end) {
                    continue;
                }
            }
            
            // 只统计 breakdown 类型的记录
            if (entry.type === 'breakdown' && entry.breakdown) {
                for (const item of entry.breakdown) {
                    if (!stats.has(item.tag)) {
                        stats.set(item.tag, new Map());
                    }
                    
                    const dateStats = stats.get(item.tag)!;
                    const currentDuration = dateStats.get(entry.date) || 0;
                    dateStats.set(entry.date, currentDuration + item.duration);
                }
            }
        }
        
        return stats;
    }

    async updateEntry(oldEntry: TimeEntry, newEntry: TimeEntry): Promise<void> {
        const data = await this.loadData();
        
        const index = data.entries.findIndex(e => 
            e.date === oldEntry.date && e.activity === oldEntry.activity
        );
        
        if (index === -1) {
            throw new Error(`未找到要更新的时间记录: ${oldEntry.date}/${oldEntry.activity}`);
        }

        const currentEntry = data.entries[index];
        if (oldEntry.timestamp && currentEntry.timestamp && currentEntry.timestamp > oldEntry.timestamp) {
            throw new Error(
                `冲突检测：${oldEntry.date}/${oldEntry.activity} 已被其他操作更新。` +
                `请刷新数据后重试。`
            );
        }

        const activityChanged = newEntry.activity !== oldEntry.activity;
        const dateChanged = newEntry.date !== oldEntry.date;

        if ((activityChanged || dateChanged) && newEntry.type !== 'breakdown') {
            newEntry.breakdown = undefined;
        }

        if (newEntry.type === 'breakdown' && newEntry.breakdown) {
            newEntry.breakdown = this.mergeBreakdownTags(newEntry.breakdown);
            newEntry.duration = newEntry.breakdown.reduce((sum, item) => sum + item.duration, 0);
        }
        
        newEntry.timestamp = Date.now();

        if (activityChanged || dateChanged) {
            const conflictIndex = data.entries.findIndex(e =>
                e.date === newEntry.date && e.activity === newEntry.activity
            );

            if (conflictIndex !== -1 && conflictIndex !== index) {
                throw new Error(
                    `冲突检测：${newEntry.date}/${newEntry.activity} 已存在记录。` +
                    `同一日期同一活动不能有多条记录，请修改活动名称或日期。`
                );
            }
        }
        
        data.entries[index] = newEntry;
        console.log(`DataService: Updated entry ${newEntry.date}/${newEntry.activity} (${newEntry.type})`);
        
        await this.saveData(data, { date: newEntry.date, activity: newEntry.activity });
    }

    async deleteEntry(entry: TimeEntry): Promise<void> {
        const data = await this.loadData();
        
        // 使用 date + activity 稳定匹配
        const index = data.entries.findIndex(e => 
            e.date === entry.date && e.activity === entry.activity
        );
        
        if (index !== -1) {
            data.entries.splice(index, 1);
            console.log(`DataService: Deleted entry: ${entry.date}/${entry.activity}`);
            
            await this.saveData(data, { date: entry.date, activity: entry.activity });
        } else {
            throw new Error(`未找到要删除的时间记录: ${entry.date}/${entry.activity}`);
        }
    }

    /**
     * 按活动名称和日期删除时间记录
     */
    async deleteEntryByActivity(activity: string, date: Date): Promise<void> {
        const data = await this.loadData();
        const dateStr = DateUtils.formatDate(date);
        
        const initialLength = data.entries.length;
        data.entries = data.entries.filter(e => !(e.activity === activity && e.date === dateStr));
        
        if (data.entries.length < initialLength) {
            console.log(`DataService: Deleted entry by activity: ${dateStr}/${activity}`);
            await this.saveData(data, { date: dateStr, activity });
        }
    }

    // ===== 数据删除与回收站功能 =====

    /**
     * 删除指定日期的所有时间记录（移至回收站）
     * @param date 要删除的日期 (YYYY-MM-DD 格式)
     * @returns 删除的记录数量
     */
    async deleteEntriesByDate(date: string): Promise<number> {
        const data = await this.loadData();
        
        // 查找该日期的所有记录
        const entriesToDelete = data.entries.filter(e => e.date === date);
        
        if (entriesToDelete.length === 0) {
            throw new Error(`未找到 ${date} 的任何时间记录`);
        }
        
        const deletedCount = entriesToDelete.length;
        
        // 创建回收站条目
        const trashItem: TrashItem = {
            id: `trash-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
            entries: [...entriesToDelete],
            deletedAt: Date.now(),
            deleteType: 'date',
            dateRange: { start: date, end: date },
            reason: `删除 ${date} 的所有数据`
        };
        
        // 从主数据中移除
        data.entries = data.entries.filter(e => e.date !== date);
        
        // 添加到回收站
        if (!data.trash) {
            data.trash = [];
        }
        data.trash.push(trashItem);
        
        console.log(`DataService: Moved ${deletedCount} entries to trash for ${date}`);
        
        // 保存并触发事件
        await this.saveData(data, { date, activity: 'TRASH' });
        
        return deletedCount;
    }

    /**
     * 批量删除多个日期的数据（移至回收站）
     * @param dates 要删除的日期数组
     * @returns 删除的记录总数
     */
    async deleteEntriesByDates(dates: string[]): Promise<number> {
        if (dates.length === 0) {
            throw new Error('请至少选择一个日期');
        }

        const data = await this.loadData();
        
        let totalDeleted = 0;
        const allDeletedEntries: TimeEntry[] = [];
        
        for (const date of dates) {
            const dayEntries = data.entries.filter(e => e.date === date);
            allDeletedEntries.push(...dayEntries);
            totalDeleted += dayEntries.length;
            
            // 从主数据中移除
            data.entries = data.entries.filter(e => e.date !== date);
        }
        
        if (totalDeleted === 0) {
            throw new Error('选中的日期没有任何时间记录');
        }
        
        // 创建单个回收站条目（批量操作）
        const sortedDates = [...dates].sort();
        const trashItem: TrashItem = {
            id: `trash-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
            entries: allDeletedEntries,
            deletedAt: Date.now(),
            deleteType: 'batch',
            dateRange: { 
                start: sortedDates[0], 
                end: sortedDates[sortedDates.length - 1] 
            },
            reason: `批量删除 ${dates.length} 天的数据 (${sortedDates[0]} ~ ${sortedDates[sortedDates.length - 1]})`
        };
        
        // 添加到回收站
        if (!data.trash) {
            data.trash = [];
        }
        data.trash.push(trashItem);
        
        console.log(`DataService: Moved ${totalDeleted} entries to trash (batch delete)`);
        
        // 保存并触发事件
        await this.saveData(data, { date: 'BATCH', activity: 'TRASH' });
        
        return totalDeleted;
    }

    /**
     * 获取指定日期的记录摘要（用于确认删除）
     */
    async getDateSummary(date: string): Promise<{
        date: string;
        entryCount: number;
        activities: string[];
        totalDuration: number;
        hasData: boolean;
    }> {
        const entries = await this.getEntries();
        const dayEntries = entries.filter(e => e.date === date);
        
        if (dayEntries.length === 0) {
            return { date, entryCount: 0, activities: [], totalDuration: 0, hasData: false };
        }
        
        const activities = [...new Set(dayEntries.map(e => e.activity))];
        const totalDuration = dayEntries.reduce((sum, e) => sum + (e.duration || 0), 0);
        
        return {
            date,
            entryCount: dayEntries.length,
            activities,
            totalDuration,
            hasData: true
        };
    }

    /**
     * 获取所有有数据的日期列表（用于批量选择）
     */
    async getAllDatesWithData(): Promise<string[]> {
        const entries = await this.getEntries();
        const dates = [...new Set(entries.map(e => e.date))].sort().reverse(); // 最新的在前
        return dates;
    }

    /**
     * 获取回收站内容
     */
    async getTrashItems(): Promise<TrashItem[]> {
        const data = await this.loadData();
        return data.trash || [];
    }

    /**
     * 清空回收站（永久删除）
     */
    async emptyTrash(): Promise<number> {
        const data = await this.loadData();
        
        if (!data.trash || data.trash.length === 0) {
            return 0;
        }
        
        const count = data.trash.length;
        data.trash = [];
        
        console.log(`DataService: Emptied trash (${count} items permanently deleted)`);
        
        await this.saveData(data, { date: 'TRASH', activity: 'EMPTY' }, true); // 静默保存
        
        return count;
    }

    /**
     * 从回收站恢复数据
     * @param trashId 回收站条目的 ID
     */
    async restoreFromTrash(trashId: string): Promise<number> {
        const data = await this.loadData();
        
        if (!data.trash || data.trash.length === 0) {
            throw new Error('回收站为空');
        }
        
        const trashIndex = data.trash.findIndex(t => t.id === trashId);
        if (trashIndex === -1) {
            throw new Error('未找到指定的回收站条目');
        }
        
        const trashItem = data.trash[trashIndex];
        const restoredCount = trashItem.entries.length;
        
        // 将记录恢复到主数据（检查冲突）
        for (const entry of trashItem.entries) {
            const exists = data.entries.some(
                e => e.date === entry.date && e.activity === entry.activity
            );
            
            if (!exists) {
                data.entries.push(entry);
            } else {
                console.warn(`DataService: Skipping duplicate entry during restore: ${entry.date}/${entry.activity}`);
            }
        }
        
        // 从回收站移除
        data.trash.splice(trashIndex, 1);
        
        console.log(`DataService: Restored ${restoredCount} entries from trash`);
        
        await this.saveData(data, { date: 'TRASH', activity: 'RESTORE' });
        
        return restoredCount;
    }

    /**
     * 从回收站永久删除指定条目
     * @param trashId 回收站条目的 ID
     */
    async permanentDeleteFromTrash(trashId: string): Promise<void> {
        const data = await this.loadData();
        
        if (!data.trash || data.trash.length === 0) {
            throw new Error('回收站为空');
        }
        
        const trashIndex = data.trash.findIndex(t => t.id === trashId);
        if (trashIndex === -1) {
            throw new Error('未找到指定的回收站条目');
        }
        
        data.trash.splice(trashIndex, 1);
        
        console.log(`DataService: Permanently deleted item from trash: ${trashId}`);
        
        await this.saveData(data, { date: 'TRASH', activity: 'PERM-DELETE' }, true);
    }

    /**
     * 自动清理过期的回收站条目（超过30天）
     */
    async cleanupExpiredTrash(): Promise<number> {
        const data = await this.loadData();
        
        if (!data.trash || data.trash.length === 0) {
            return 0;
        }
        
        const now = Date.now();
        const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
        
        const initialLength = data.trash.length;
        data.trash = data.trash.filter(item => {
            const age = now - item.deletedAt;
            return age < THIRTY_DAYS_MS; // 保留30天内的
        });
        
        const removedCount = initialLength - data.trash.length;
        
        if (removedCount > 0) {
            console.log(`DataService: Cleaned up ${removedCount} expired trash items`);
            await this.saveData(data, { date: 'TRASH', activity: 'AUTO-CLEANUP' }, true);
        }
        
        return removedCount;
    }

    /**
     * 将简单记录转换为分解记录
     */
    async migrateSimpleToBreakdown(entry: TimeEntry, initialBreakdown: BreakdownItem[]): Promise<TimeEntry> {
        if (initialBreakdown.length === 0) {
            throw new Error('转换时至少需要一个子项');
        }
        
        const newEntry: TimeEntry = {
            ...entry,
            type: 'breakdown',
            breakdown: this.mergeBreakdownTags(initialBreakdown),
            tags: [] // 清空顶层标签
        };
        
        // 自动计算总时长
        newEntry.duration = newEntry.breakdown!.reduce((sum, item) => sum + item.duration, 0);
        
        // 更新到数据库
        await this.updateEntry(entry, newEntry);
        
        return newEntry;
    }

    // 清除缓存，强制重新加载数据
    clearCache(): void {
        console.log(`DataService: Clearing cache (previous version=${this.cacheVersion})`);
        this.cachedData = null;
        this.lastModified = 0;
        this.cacheVersion = 0;
    }

    // ===== 归档功能 =====

    /**
     * 归档指定月份的数据
     * @param year 年份（如 2026）
     * @param month 月份（1-12）
     */
    async archiveMonth(year: number, month: number): Promise<void> {
        const data = await this.loadData();
        
        // 获取该月的日期范围
        const dateRange = DateUtils.getMonthDateRange(year, month);
        
        if (!dateRange) {
            throw new Error('无效的日期范围');
        }
        
        // 筛选该月数据
        const monthEntries = data.entries.filter(entry => 
            entry.date >= dateRange.start && entry.date <= dateRange.end
        );
        
        if (monthEntries.length === 0) {
            throw new Error('该月没有数据可归档');
        }
        
        // 创建归档ID和文件路径
        const archiveId = `${year}-${String(month).padStart(2, '0')}`;
        const archiveName = `${year}年${month}月`;
        const archivePath = `archives/${archiveId}.json`;
        
        // 提取该月使用的活动和标签
        const monthActivities = new Set<string>();
        const monthTags = new Set<string>();
        
        monthEntries.forEach(entry => {
            monthActivities.add(entry.activity);
            if (entry.tags) {
                entry.tags.forEach(tag => monthTags.add(tag));
            }
            if (entry.breakdown) {
                entry.breakdown.forEach(item => monthTags.add(item.tag));
            }
        });
        
        // 计算总时长
        const totalDuration = monthEntries.reduce((sum, entry) => sum + entry.duration, 0);
        
        // 创建归档数据对象
        const archiveData: ArchiveData = {
            metadata: {
                id: archiveId,
                name: archiveName,
                dateRange: {
                    start: dateRange.start,
                    end: dateRange.end
                },
                entryCount: monthEntries.length,
                totalDuration: totalDuration,
                createdAt: new Date().toISOString()
            },
            entries: monthEntries,
            activities: Array.from(monthActivities),
            tags: Array.from(monthTags)
        };
        
        // 保存归档文件
        await this.saveArchiveFile(archivePath, archiveData);
        
        try {
            // 从主数据中移除已归档的记录
            data.entries = data.entries.filter(entry => 
                !(entry.date >= dateRange.start && entry.date <= dateRange.end)
            );

            // 添加归档记录到主数据
            if (!data.archives) {
                data.archives = [];
            }

            // 检查是否已存在相同ID的归档
            const existingArchiveIndex = data.archives.findIndex(a => a.id === archiveId);
            const archiveInfo: ArchiveInfo = {
                id: archiveId,
                name: archiveName,
                date: DateUtils.getToday(),
                entryCount: monthEntries.length,
                file: archivePath
            };

            if (existingArchiveIndex !== -1) {
                data.archives[existingArchiveIndex] = archiveInfo;
            } else {
                data.archives.push(archiveInfo);
            }

            // 保存更新后的主数据
            await this.saveData(data);
        } catch (error) {
            try {
                const dir = this.dataDir;
                const fullPath = normalizePath(dir ? dir + '/' + archivePath : archivePath);
                const archiveFile = this.app.vault.getAbstractFileByPath(fullPath);
                if (archiveFile instanceof TFile) {
                    await this.app.vault.delete(archiveFile);
                }
            } catch (cleanupError) {
                console.warn('DataService: Failed to clean up archive file after save error:', cleanupError);
            }
            throw new Error(`归档保存失败，已回滚归档文件: ${(error as Error).message}`);
        }
        
        console.log(`DataService: Archived ${monthEntries.length} entries for ${archiveName}`);
        
        // 触发归档事件
        globalEvents.emit('data-updated', { type: 'archive', month: archiveId });
    }

    /**
     * 加载指定归档数据
     */
    async loadArchive(archiveId: string): Promise<ArchiveData> {
        const data = await this.loadData();
        
        if (!data.archives || data.archives.length === 0) {
            throw new Error('没有任何归档');
        }
        
        const archiveInfo = data.archives.find(a => a.id === archiveId);
        if (!archiveInfo) {
            throw new Error(`未找到归档 "${archiveId}"`);
        }
        
        try {
            const dir = this.dataDir;
            const filePath = normalizePath(dir ? dir + '/' + archiveInfo.file : archiveInfo.file);
            const file = this.app.vault.getAbstractFileByPath(filePath);
            
            if (!(file instanceof TFile)) {
                throw new Error('归档文件不存在');
            }
            
            const content = await this.app.vault.read(file);
            return JSON.parse(content) as ArchiveData;
        } catch (error) {
            throw new Error(`无法读取归档文件：${(error as Error).message}`);
        }
    }

    /**
     * 获取所有归档列表
     */
    async listArchives(): Promise<ArchiveInfo[]> {
        const data = await this.loadData();
        return data.archives || [];
    }

    /**
     * 删除指定归档
     */
    async deleteArchive(archiveId: string): Promise<void> {
        const data = await this.loadData();
        
        if (!data.archives || data.archives.length === 0) {
            throw new Error('没有任何归档');
        }
        
        const archiveIndex = data.archives.findIndex(a => a.id === archiveId);
        if (archiveIndex === -1) {
            throw new Error(`未找到归档 "${archiveId}"`);
        }
        
        const archive = data.archives[archiveIndex];
        
        // 删除归档文件
        try {
            const dir = this.dataDir;
            const file = this.app.vault.getAbstractFileByPath(normalizePath(dir ? dir + '/' + archive.file : archive.file));
            if (file instanceof TFile) {
                await this.app.vault.delete(file);
            }
        } catch (error) {
            console.warn('Failed to delete archive file:', error);
        }
        
        // 从归档列表中移除
        data.archives.splice(archiveIndex, 1);
        
        // 保存更新后的主数据
        await this.saveData(data);
        
        console.log(`DataService: Deleted archive ${archiveId}`);
        
        // 触发删除事件
        globalEvents.emit('data-updated', { type: 'archive-deleted', month: archiveId });
    }

    /**
     * 将归档数据导入回主数据库
     */
    async importArchive(archiveId: string): Promise<number> {
        let archiveData: ArchiveData;
        try {
            archiveData = await this.loadArchive(archiveId);
        } catch (error) {
            const msg = (error as Error).message;
            if (msg.includes('归档文件不存在') || msg.includes('无法读取归档文件')) {
                const data = await this.loadData();
                if (data.archives) {
                    data.archives = data.archives.filter(a => a.id !== archiveId);
                    await this.saveData(data, undefined, true);
                }
                throw new Error(`归档文件 "${archiveId}" 已被手动删除，归档信息已自动清理。请重新归档该月份数据后再导入。`);
            }
            throw error;
        }

        const data = await this.loadData();

        let importedCount = 0;
        let overwrittenCount = 0;

        for (const entry of archiveData.entries) {
            const existingIndex = data.entries.findIndex(
                e => e.date === entry.date && e.activity === entry.activity
            );

            if (existingIndex !== -1) {
                const existing = data.entries[existingIndex];
                if (existing.timestamp && entry.timestamp && existing.timestamp > entry.timestamp) {
                    continue;
                }
                data.entries[existingIndex] = entry;
                overwrittenCount++;
            } else {
                data.entries.push(entry);
            }

            importedCount++;
        }

        if (overwrittenCount > 0) {
            console.log(`DataService: Import overwrote ${overwrittenCount} newer existing entries`);
        }

        try {
            const archiveInfo = data.archives?.find(a => a.id === archiveId);
            if (archiveInfo) {
                const dir = this.dataDir;
                const filePath = normalizePath(dir ? dir + '/' + archiveInfo.file : archiveInfo.file);
                const file = this.app.vault.getAbstractFileByPath(filePath);
                if (file instanceof TFile) {
                    await this.app.vault.delete(file);
                }
            }
            
            if (data.archives) {
                data.archives = data.archives.filter(a => a.id !== archiveId);
            }
        } catch (error) {
            console.warn('DataService: Failed to remove archive file after import:', error);
        }

        await this.saveData(data);

        console.log(`DataService: Imported ${importedCount} entries from archive ${archiveId}`);

        globalEvents.emit('data-updated', { type: 'import', month: archiveId, count: importedCount });

        return importedCount;
    }

    /**
     * 获取归档目录的基础路径
     */
    private get dataDir(): string {
        const pathParts = this.dataFilePath.split(/[/\\]/);
        pathParts.pop();
        return pathParts.join('/');
    }

    private async saveArchiveFile(filePath: string, archiveData: ArchiveData): Promise<void> {
        const dir = this.dataDir;
        const fullPath = normalizePath(dir ? dir + '/' + filePath : filePath);
        const content = JSON.stringify(archiveData, null, 2);

        const file = this.app.vault.getAbstractFileByPath(fullPath);
        if (file instanceof TFile) {
            await this.app.vault.modify(file, content);
        } else {
            const dirPath = fullPath.substring(0, fullPath.lastIndexOf('/'));
            const dir = this.app.vault.getAbstractFileByPath(dirPath);
            if (!dir) {
                await this.app.vault.createFolder(dirPath);
            }
            await this.app.vault.create(fullPath, content);
        }
    }

    /**
     * 检查指定月份是否可以归档（是否有数据且未被归档过）
     */
    async canArchiveMonth(year: number, month: number): Promise<{ canArchive: boolean; reason?: string; count: number }> {
        const data = await this.loadData();
        const dateRange = DateUtils.getMonthDateRange(year, month);

        if (!dateRange) {
            return { canArchive: false, reason: '无效的日期范围', count: 0 };
        }

        // 统计该月的记录数
        const monthEntries = data.entries.filter(entry =>
            entry.date >= dateRange.start && entry.date <= dateRange.end
        );

        if (monthEntries.length === 0) {
            return { canArchive: false, reason: '该月没有数据可归档', count: 0 };
        }

        // 检查是否已经归档过
        const archiveId = `${year}-${String(month).padStart(2, '0')}`;
        const isAlreadyArchived = data.archives?.some(a => a.id === archiveId);

        if (isAlreadyArchived) {
            return { canArchive: false, reason: '该月已经被归档过了', count: monthEntries.length };
        }

        return { canArchive: true, count: monthEntries.length };
    }

    // ===== 数据导出功能 =====

    /**
     * 导出数据为 CSV 格式（Excel 兼容）
     * @param options 导出选项
     * @returns CSV 字符串内容
     */
    async exportToCSV(options?: {
        dateRange?: { start: string; end: string };
        activities?: string[];
        includeBreakdown?: boolean;
    }): Promise<string> {
        let entries = await this.getEntries();

        if (options?.dateRange) {
            entries = entries.filter(e =>
                e.date >= options.dateRange!.start &&
                e.date <= options.dateRange!.end
            );
        }

        if (options?.activities && options.activities.length > 0) {
            entries = entries.filter(e =>
                options.activities!.includes(e.activity)
            );
        }

        const headers = ['日期', '活动', '类型', '标签', '时长(分钟)', '时长(可读)', '备注'];

        const rows: string[][] = [];

        for (const entry of entries) {
            if (entry.type === 'breakdown' && entry.breakdown && options?.includeBreakdown) {
                for (const item of entry.breakdown) {
                    rows.push([
                        entry.date,
                        entry.activity,
                        'breakdown',
                        item.tag,
                        item.duration.toString(),
                        this.formatDuration(item.duration),
                        item.note || ''
                    ]);
                }
            } else {
                rows.push([
                    entry.date,
                    entry.activity,
                    entry.type || 'simple',
                    entry.tags?.join(';') || '',
                    entry.duration.toString(),
                    this.formatDuration(entry.duration),
                    ''
                ]);
            }
        }

        const csvContent = [
            headers.join(','),
            ...rows.map(row =>
                row.map(cell => `"${(cell || '').replace(/"/g, '""')}"`).join(',')
            )
        ].join('\n');

        return '\uFEFF' + csvContent;
    }

    /**
     * 导出数据为 Markdown 格式报告
     * @param options 导出选项
     * @returns Markdown 字符串内容
     */
    async exportToMarkdown(options: {
        range: 'week' | 'month' | 'year' | 'custom';
        template?: 'full' | 'summary';
        dateRange?: { start: string; end: string };
    }): Promise<string> {
        const allEntries = await this.getEntries();
        let filteredEntries = [...allEntries];

        const now = new Date();
        let startDate: Date;
        let endDate: Date = now;
        let rangeLabel: string;

        switch (options.range) {
            case 'week': {
                const weekRange = DateUtils.getWeekRange(now);
                startDate = weekRange.start;
                endDate = weekRange.end;
                rangeLabel = '本周';
                break;
            }
            case 'month': {
                const monthRange = DateUtils.getMonthRange(now);
                startDate = monthRange.start;
                endDate = monthRange.end;
                rangeLabel = '本月';
                break;
            }
            case 'year':
                startDate = new Date(now.getFullYear(), 0, 1);
                startDate.setHours(0, 0, 0, 0);
                endDate = new Date(now.getFullYear(), 11, 31, 23, 59, 59, 999);
                rangeLabel = '本年';
                break;
            default:
                if (options.dateRange) {
                    startDate = DateUtils.parseDate(options.dateRange.start);
                    endDate = DateUtils.parseDate(options.dateRange.end);
                    endDate.setHours(23, 59, 59, 999);
                    rangeLabel = `${options.dateRange.start} ~ ${options.dateRange.end}`;
                } else {
                    startDate = new Date(now);
                    startDate.setDate(now.getDate() - 7);
                    startDate.setHours(0, 0, 0, 0);
                    rangeLabel = '最近7天';
                }
        }

        if (options.range !== 'custom' || !options.dateRange) {
            const startStr = DateUtils.formatDate(startDate);
            const endStr = DateUtils.formatDate(endDate);
            filteredEntries = filteredEntries.filter(entry =>
                entry.date >= startStr && entry.date <= endStr
            );
        }

        const totalDuration = filteredEntries.reduce((sum, e) => sum + (e.duration || 0), 0);
        const dateSet = new Set(filteredEntries.map(e => e.date));
        const daysWithData = dateSet.size || 1;
        const avgDailyDuration = Math.round(totalDuration / daysWithData);

        const activityMap = new Map<string, { duration: number; count: number }>();
        filteredEntries.forEach(entry => {
            const existing = activityMap.get(entry.activity) || { duration: 0, count: 0 };
            existing.duration += entry.duration || 0;
            existing.count += 1;
            activityMap.set(entry.activity, existing);
        });

        const efficiencyIndex = avgDailyDuration > 0 ? Math.round((avgDailyDuration / 480) * 100) : 0;

        let markdown = '';

        if (options.template === 'summary') {
            markdown = this.generateMarkdownSummary(
                rangeLabel,
                totalDuration,
                daysWithData,
                avgDailyDuration,
                efficiencyIndex,
                activityMap,
                filteredEntries.length
            );
        } else {
            markdown = this.generateMarkdownFullReport(
                rangeLabel,
                totalDuration,
                daysWithData,
                avgDailyDuration,
                efficiencyIndex,
                activityMap,
                filteredEntries,
                DateUtils.formatDate(startDate),
                DateUtils.formatDate(endDate)
            );
        }

        return markdown;
    }

    /**
     * 导出完整 JSON 备份
     * @param includeArchives 是否包含归档数据
     * @returns JSON 字符串内容
     */
    async exportToJSONBackup(includeArchives: boolean = true): Promise<string> {
        const data = await this.loadData();

        const backupData = {
            version: '1.0.0',
            exportDate: new Date().toISOString(),
            source: 'obsidian-time-tracker',
            metadata: {
                totalEntries: data.entries.length,
                activities: data.activities,
                tags: data.tags || [],
                dateRange: data.entries.length > 0 ? {
                    start: data.entries.reduce((min, e) => e.date < min ? e.date : min, data.entries[0].date),
                    end: data.entries.reduce((max, e) => e.date > max ? e.date : max, data.entries[0].date)
                } : null
            },
            data: {
                entries: data.entries,
                archives: includeArchives ? (data.archives || []) : []
            },
            statistics: {
                totalDuration: data.entries.reduce((sum, e) => sum + (e.duration || 0), 0),
                activityCount: data.activities.length,
                tagCount: (data.tags || []).length,
                archiveCount: (data.archives || []).length
            }
        };

        return JSON.stringify(backupData, null, 2);
    }

    /**
     * 格式化时长为可读字符串
     */
    private formatDuration(minutes: number): string {
        const h = Math.floor(minutes / 60);
        const m = minutes % 60;
        if (h > 0 && m > 0) return `${h}h${m}m`;
        if (h > 0) return `${h}h`;
        return `${m}m`;
    }

    /**
     * 生成 Markdown 简要摘要报告
     */
    private generateMarkdownSummary(
        rangeLabel: string,
        totalDuration: number,
        daysRecorded: number,
        avgDailyDuration: number,
        efficiencyIndex: number,
        activityMap: Map<string, { duration: number; count: number }>,
        entryCount: number
    ): string {
        let md = `# 📊 ${rangeLabel}时间追踪摘要\n\n`;
        md += `## 📈 核心指标\n\n`;
        md += `| 指标 | 数值 |\n|------|------|\n`;
        md += `| **总时长** | **${this.formatDuration(totalDuration)}** |\n`;
        md += `| 记录天数 | ${daysRecorded} 天 |\n`;
        md += `| 日均时长 | ${this.formatDuration(avgDailyDuration)} |\n`;
        md += `| 效率指数 | ${efficiencyIndex}% ${efficiencyIndex >= 80 ? '(优秀)' : efficiencyIndex >= 50 ? '(良好)' : '(待提升)'} |\n`;
        md += `| 记录条数 | ${entryCount} 条 |\n\n`;

        md += `## 🎯 活动分布\n\n`;
        md += `| 活动 | 时长 | 占比 | 记录数 |\n|------|------|------|--------|\n`;

        const sortedActivities = Array.from(activityMap.entries())
            .sort((a, b) => b[1].duration - a[1].duration);

        for (const [activity, stats] of sortedActivities) {
            const percentage = totalDuration > 0 ? ((stats.duration / totalDuration) * 100).toFixed(1) : '0';
            md += `| ${activity} | ${this.formatDuration(stats.duration)} | ${percentage}% | ${stats.count} 条 |\n`;
        }

        md += `\n---\n\n*由 Time Tracker 插件自动生成于 ${new Date().toLocaleString()}*\n`;

        return md;
    }

    /**
     * 生成 Markdown 完整详细报告
     */
    private generateMarkdownFullReport(
        rangeLabel: string,
        totalDuration: number,
        daysRecorded: number,
        avgDailyDuration: number,
        efficiencyIndex: number,
        activityMap: Map<string, { duration: number; count: number }>,
        filteredEntries: any[],
        startDate: string,
        endDate: string
    ): string {
        let md = `# 📊 ${rangeLabel}时间追踪报告\n\n`;
        md += `> 时间范围：${startDate} ~ ${endDate}\n\n`;

        md += `## 📈 总体统计\n\n`;
        md += `| 指标 | 数值 |\n|------|------|\n`;
        md += `| **总时长** | **${this.formatDuration(totalDuration)}** (${totalDuration} 分钟) |\n`;
        md += `| 记录天数 | ${daysRecorded} 天 |\n`;
        md += `| 日均时长 | ${this.formatDuration(avgDailyDuration)} |\n`;
        md += `| 效率指数 | ${efficiencyIndex}% ${efficiencyIndex >= 80 ? '✅ 优秀' : efficiencyIndex >= 50 ? '⚠️ 良好' : '❌ 待提升'} |\n`;
        md += `| 活动种类 | ${activityMap.size} 个 |\n`;
        md += `| 总记录数 | ${filteredEntries.length} 条 |\n\n`;

        md += `## 🎯 活动分布详情\n\n`;

        const sortedActivities = Array.from(activityMap.entries())
            .sort((a, b) => b[1].duration - a[1].duration);

        for (const [activity, stats] of sortedActivities) {
            const percentage = totalDuration > 0 ? ((stats.duration / totalDuration) * 100).toFixed(1) : '0';
            md += `### ${activity} (${percentage}% - ${this.formatDuration(stats.duration)})\n\n`;

            const activityEntries = filteredEntries
                .filter(e => e.activity === activity)
                .sort((a, b) => a.date.localeCompare(b.date));

            if (activityEntries.some(e => e.type === 'breakdown' && e.breakdown)) {
                md += `| 日期 | 标签 | 时长 | 备注 |\n|------|------|------|------|\n`;
                for (const entry of activityEntries) {
                    if (entry.type === 'breakdown' && entry.breakdown) {
                        for (const item of entry.breakdown) {
                            md += `| ${entry.date} | ${item.tag} | ${this.formatDuration(item.duration)} | ${item.note || '-'} |\n`;
                        }
                    }
                }
            } else {
                md += `| 日期 | 时长 |\n|------|------|\n`;
                for (const entry of activityEntries) {
                    md += `| ${entry.date} | ${this.formatDuration(entry.duration)} |\n`;
                }
            }
            md += `\n`;
        }

        md += `## 💡 总结与建议\n\n`;
        const topActivity = sortedActivities[0];
        if (topActivity) {
            md += `- **最专注的活动**: ${topActivity[0]} (${this.formatDuration(topActivity[1].duration)}, 占 ${(topActivity[1].duration / totalDuration * 100).toFixed(1)}%)\n`;
        }

        if (efficiencyIndex >= 80) {
            md += `- ✅ 效率表现优秀！继续保持良好的时间管理习惯。\n`;
        } else if (efficiencyIndex >= 50) {
            md += `- ⚠️ 效率表现良好，还有提升空间。建议优化时间分配。\n`;
        } else {
            md += `- ❌ 效率有待提高。建议制定更明确的时间计划。\n`;
        }

        md += `\n---\n\n*报告由 [Time Tracker](https://github.com/your-repo) 插件自动生成于 ${new Date().toLocaleString('zh-CN')}*\n`;

        return md;
    }

    /**
     * 检查是否需要数据备份提醒
     * 如果超过 30 天没有备份，返回 true
     */
    async checkBackupReminder(): Promise<{
        shouldRemind: boolean;
        lastBackupDate?: string;
        daysSinceBackup: number;
        entryCount: number;
        totalDuration: number;
    }> {
        const data = await this.loadData();
        
        // 检查是否有备份记录（通过检查归档数量或数据文件修改时间）
        const archives = data.archives || [];
        let lastBackupDate: string | undefined;
        let daysSinceBackup = 0;
        
        // 如果有归档，使用最近的归档日期作为最后备份日期
        if (archives.length > 0) {
            const sortedArchives = [...archives].sort((a, b) => 
                b.date.localeCompare(a.date)
            );
            lastBackupDate = sortedArchives[0].date;
            const lastBackup = new Date(lastBackupDate);
            const now = new Date();
            const diffTime = Math.abs(now.getTime() - lastBackup.getTime());
            daysSinceBackup = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
        } else {
            // 如果没有归档，使用数据文件的修改时间
            try {
                const file = this.app.vault.getAbstractFileByPath(this.dataFilePath);
                if (file instanceof TFile) {
                    const fileDate = new Date(file.stat.mtime);
                    lastBackupDate = DateUtils.formatDate(fileDate);
                    const now = new Date();
                    const diffTime = Math.abs(now.getTime() - fileDate.getTime());
                    daysSinceBackup = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
                }
            } catch (error) {
                console.error('检查备份时间失败:', error);
            }
        }
        
        // 计算当前数据量
        const entryCount = data.entries.length;
        const totalDuration = data.entries.reduce((sum, e) => sum + e.duration, 0);
        
        // 如果超过 30 天没有备份，或者从未备份过且记录数超过 50 条，建议备份
        const shouldRemind = daysSinceBackup >= 30 || (daysSinceBackup === 0 && entryCount >= 50);
        
        return {
            shouldRemind,
            lastBackupDate,
            daysSinceBackup,
            entryCount,
            totalDuration
        };
    }

    // ===== DayNote CRUD 操作 =====

    /**
     * 添加或更新某天的备注
     * @param date 日期 (YYYY-MM-DD)
     * @param note 备注内容
     */
    async addDayNote(date: string, note: string): Promise<DayNote> {
        const data = await this.loadData();
        
        // 确保 dayNotes 数组存在
        if (!data.dayNotes) {
            data.dayNotes = [];
        }
        
        // 验证输入
        if (!date || !date.match(/^\d{4}-\d{2}-\d{2}$/)) {
            throw new Error('日期格式无效，请使用 YYYY-MM-DD 格式');
        }
        
        if (!note || note.trim() === '') {
            throw new Error('备注内容不能为空');
        }
        
        // 检查是否已存在该日期的备注
        const existingIndex = data.dayNotes.findIndex(n => n.date === date);
        
        let dayNote: DayNote;
        
        if (existingIndex !== -1) {
            // 更新现有备注
            dayNote = {
                ...data.dayNotes[existingIndex],
                note: note.trim(),
                updatedAt: Date.now()
            };
            data.dayNotes[existingIndex] = dayNote;
            console.log(`DataService: Updated day note for ${date}`);
        } else {
            // 添加新备注
            dayNote = {
                date,
                note: note.trim(),
                createdAt: Date.now()
            };
            data.dayNotes.push(dayNote);
            console.log(`DataService: Added new day note for ${date}`);
        }
        
        await this.saveData(data);
        
        return dayNote;
    }

    /**
     * 删除某天的备注
     * @param date 日期 (YYYY-MM-DD)
     */
    async removeDayNote(date: string): Promise<void> {
        const data = await this.loadData();
        
        if (!data.dayNotes) {
            return;  // 没有备注数据，无需操作
        }
        
        const initialLength = data.dayNotes.length;
        data.dayNotes = data.dayNotes.filter(n => n.date !== date);
        
        if (data.dayNotes.length === initialLength) {
            throw new Error(`未找到 ${date} 的备注记录`);
        }
        
        await this.saveData(data);
        console.log(`DataService: Removed day note for ${date}`);
    }

    /**
     * 获取某天的备注
     * @param date 日期 (YYYY-MM-DD)
     * @returns 备注对象，如果不存在则返回 undefined
     */
    async getDayNote(date: string): Promise<DayNote | undefined> {
        const data = await this.loadData();
        
        if (!data.dayNotes) {
            return undefined;
        }
        
        return data.dayNotes.find(n => n.date === date);
    }

    /**
     * 获取所有备注（可选按日期范围过滤）
     * @param startDate 开始日期（可选）
     * @param endDate 结束日期（可选）
     * @returns 备注列表
     */
    async getAllDayNotes(startDate?: string, endDate?: string): Promise<DayNote[]> {
        const data = await this.loadData();
        
        if (!data.dayNotes) {
            return [];
        }
        
        let notes = [...data.dayNotes];
        
        // 按日期范围过滤
        if (startDate) {
            notes = notes.filter(n => n.date >= startDate);
        }
        if (endDate) {
            notes = notes.filter(n => n.date <= endDate);
        }
        
        // 按日期排序（最新的在前）
        notes.sort((a, b) => b.date.localeCompare(a.date));
        
        return notes;
    }

    /**
     * 批量导入备注（用于备份恢复）
     * @param notes 备注数组
     */
    async importDayNotes(notes: DayNote[]): Promise<void> {
        if (!notes || notes.length === 0) {
            throw new Error('导入数据不能为空');
        }
        
        const data = await this.loadData();
        
        // 确保 dayNotes 数组存在
        if (!data.dayNotes) {
            data.dayNotes = [];
        }
        
        // 合并或覆盖
        for (const note of notes) {
            const existingIndex = data.dayNotes.findIndex(n => n.date === note.date);
            
            if (existingIndex !== -1) {
                // 更新现有
                data.dayNotes[existingIndex] = {
                    ...note,
                    updatedAt: Date.now()
                };
            } else {
                // 添加新备注
                data.dayNotes.push({
                    ...note,
                    createdAt: note.createdAt || Date.now()
                });
            }
        }
        
        await this.saveData(data);
        console.log(`DataService: Imported ${notes.length} day notes`);
    }

    // ===== 目标功能 =====

    async getGoals(): Promise<GoalConfig[]> {
        const data = await this.loadData();
        return data.goals || [];
    }

    async addGoal(goal: Omit<GoalConfig, 'id'>): Promise<GoalConfig> {
        const data = await this.loadData();

        if (!data.goals) {
            data.goals = [];
        }

        const newGoal: GoalConfig = {
            ...goal,
            id: `goal_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`
        };

        data.goals.push(newGoal);
        await this.saveData(data);

        console.log(`DataService: Added goal: ${newGoal.activity} (${newGoal.period} ${newGoal.targetMinutes}m)`);
        return newGoal;
    }

    async removeGoal(goalId: string): Promise<void> {
        const data = await this.loadData();

        if (!data.goals) return;

        const initialLength = data.goals.length;
        data.goals = data.goals.filter(g => g.id !== goalId);

        if (data.goals.length < initialLength) {
            await this.saveData(data);
            console.log(`DataService: Removed goal: ${goalId}`);
        }
    }

    async updateGoal(goalId: string, updates: Partial<Omit<GoalConfig, 'id'>>): Promise<void> {
        const data = await this.loadData();

        if (!data.goals) return;

        const index = data.goals.findIndex(g => g.id === goalId);
        if (index !== -1) {
            data.goals[index] = { ...data.goals[index], ...updates };
            await this.saveData(data);
            console.log(`DataService: Updated goal: ${goalId}`);
        }
    }

    async getGoalProgress(goal: GoalConfig): Promise<{ actualMinutes: number; targetMinutes: number }> {
        const entries = await this.getEntries();
        const today = DateUtils.getToday();

        let filteredEntries: TimeEntry[];

        if (goal.period === 'daily') {
            filteredEntries = entries.filter(e => e.date === today && e.activity === goal.activity);
        } else {
            const weekRange = DateUtils.getWeekRange(new Date());
            const startDate = DateUtils.formatDate(weekRange.start);
            const endDate = DateUtils.formatDate(weekRange.end);
            filteredEntries = entries.filter(e =>
                e.date >= startDate && e.date <= endDate && e.activity === goal.activity
            );
        }

        const actualMinutes = filteredEntries.reduce((sum, e) => sum + (e.duration || 0), 0);

        return {
            actualMinutes,
            targetMinutes: goal.targetMinutes
        };
    }

    async getAllGoalProgress(): Promise<Array<GoalConfig & { actualMinutes: number; percent: number }>> {
        const goals = await this.getGoals();
        const enabledGoals = goals.filter(g => g.enabled);

        const results: Array<GoalConfig & { actualMinutes: number; percent: number }> = [];

        for (const goal of enabledGoals) {
            const progress = await this.getGoalProgress(goal);
            const percent = goal.targetMinutes > 0
                ? Math.min(100, Math.round((progress.actualMinutes / goal.targetMinutes) * 100))
                : 0;

            results.push({
                ...goal,
                actualMinutes: progress.actualMinutes,
                percent
            });
        }

        return results;
    }

}
