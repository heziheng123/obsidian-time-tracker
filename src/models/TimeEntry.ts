export interface BreakdownItem {
    tag: string;
    duration: number;
    note?: string;
}

export type EntryType = 'simple' | 'breakdown';

export interface TimeEntry {
    date: string;
    activity: string;
    duration: number;
    timestamp?: number;
    type?: EntryType;
    tags?: string[];
    breakdown?: BreakdownItem[];
}

export interface DayNote {
    date: string;
    note: string;
    createdAt?: number;
    updatedAt?: number;
}

export type GoalPeriod = 'daily' | 'weekly';

export interface GoalConfig {
    id: string;
    activity: string;
    targetMinutes: number;
    period: GoalPeriod;
    enabled: boolean;
}

export interface TimeTrackerData {
    entries: TimeEntry[];
    activities: string[];
    tags: string[];
    archives?: ArchiveInfo[];
    dayNotes?: DayNote[];
    goals?: GoalConfig[];
    trash?: TrashItem[];  // 回收站
}

export interface TrashItem {
    id: string;
    entries: TimeEntry[];
    deletedAt: number;  // 删除时间戳
    deleteType: 'single' | 'batch' | 'date';
    dateRange?: { start: string; end: string };  // 批量删除时的日期范围
    reason: string;  // 删除原因描述
}

export interface ArchiveInfo {
    id: string;
    name: string;
    date: string;
    entryCount: number;
    file: string;
}

export interface ArchiveData {
    metadata: {
        id: string;
        name: string;
        dateRange: {
            start: string;
            end: string;
        };
        entryCount: number;
        totalDuration: number;
        createdAt: string;
    };
    entries: TimeEntry[];
    activities: string[];
    tags: string[];
}

export const DEFAULT_ACTIVITIES = [
    "工作",
    "学习",
    "运动",
    "娱乐",
    "阅读",
    "社交"
];

export const DEFAULT_TAGS: string[] = [];
