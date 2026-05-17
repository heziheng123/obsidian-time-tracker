export class DateUtils {
    static escapeHtml(str: string): string {
        return str
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    static formatDate(date: Date): string {
        const y = date.getFullYear();
        const m = String(date.getMonth() + 1).padStart(2, '0');
        const d = String(date.getDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
    }

    static parseDate(dateString: string): Date {
        const parts = dateString.split('-').map(Number);
        if (parts.length !== 3 || parts.some(isNaN)) {
            return new Date(NaN);
        }
        const [y, m, d] = parts;
        const date = new Date(y, m - 1, d);
        if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) {
            return new Date(NaN);
        }
        return date;
    }

    static getToday(): string {
        return this.formatDate(new Date());
    }

    static getDateRange(range: 'week' | 'month' | 'all'): { start: Date; end: Date } | null {
        const end = new Date();

        switch (range) {
            case 'week':
                // 使用自然周（周一到周日）
                return this.getWeekRange(end);
            case 'month':
                return this.getMonthRange(end);
            case 'all':
                return null;
        }

        return null;
    }

    static isDateInRange(date: string, range: { start: Date; end: Date } | null): boolean {
        if (!range) return true;
        const checkDate = this.parseDate(date);
        if (isNaN(checkDate.getTime())) return false;
        return checkDate >= range.start && checkDate <= range.end;
    }

    // 获取自然周的范围（周一到周日）
    static getWeekRange(date: Date): { start: Date; end: Date } {
        const currentDay = date.getDay();
        const diff = date.getDate() - currentDay + (currentDay === 0 ? -6 : 1); // 调整为周一
        
        const start = new Date(date);
        start.setDate(diff);
        start.setHours(0, 0, 0, 0);
        
        const end = new Date(start);
        end.setDate(start.getDate() + 6);
        end.setHours(23, 59, 59, 999);
        
        return { start, end };
    }

    // 获取月份的范围
    static getMonthRange(date: Date): { start: Date; end: Date } {
        const start = new Date(date.getFullYear(), date.getMonth(), 1);
        const end = new Date(date.getFullYear(), date.getMonth() + 1, 0, 23, 59, 59, 999);
        
        return { start, end };
    }

    // 获取指定月份的日期范围（字符串格式，用于归档）
    static getMonthDateRange(year: number, month: number): { start: string; end: string } | null {
        if (month < 1 || month > 12) return null;
        
        const date = new Date(year, month - 1, 1); // JavaScript的月份是0-11
        const range = this.getMonthRange(date);
        
        return {
            start: this.formatDate(range.start),
            end: this.formatDate(range.end)
        };
    }

    // 获取周的标识（YYYY-WW）
    static getWeekKey(dateString: string): string {
        const date = this.parseDate(dateString);
        if (isNaN(date.getTime())) return dateString;
        const year = date.getFullYear();
        const weekNumber = this.getWeekNumber(date);
        return `${year}-W${weekNumber.toString().padStart(2, '0')}`;
    }

    // 获取日期所在的周数
    private static getWeekNumber(date: Date): number {
        const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
        const dayNum = d.getUTCDay() || 7;
        d.setUTCDate(d.getUTCDate() + 4 - dayNum);
        const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
        return Math.ceil((((d.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
    }

    static getPreviousDate(dateStr: string): string {
        return this.getDateDaysAgo(dateStr, 1);
    }

    static getDateDaysAgo(dateStr: string, days: number): string {
        const date = this.parseDate(dateStr);
        if (isNaN(date.getTime())) return dateStr;
        date.setDate(date.getDate() - days);
        return this.formatDate(date);
    }

    static inferCategoryFromActivity(activity: string): string {
        const lower = activity.toLowerCase();
        const studyKeywords = ['学习', '学', '读书', '阅读', '课程', '复习', '研究', 'study', 'learn', 'read'];
        const workKeywords = ['工作', '办公', '会议', '项目', '开发', '编码', 'work', 'office', 'meeting', 'code', 'coding'];
        const lifeKeywords = ['生活', '家务', '购物', '做饭', '清洁', '整理', 'life', 'chore', 'cook', 'clean'];
        const exerciseKeywords = ['运动', '健身', '跑步', '锻炼', '瑜伽', '游泳', 'exercise', 'gym', 'run', 'sport', 'workout'];
        
        if (studyKeywords.some(k => lower.includes(k))) return 'study';
        if (workKeywords.some(k => lower.includes(k))) return 'work';
        if (exerciseKeywords.some(k => lower.includes(k))) return 'exercise';
        if (lifeKeywords.some(k => lower.includes(k))) return 'life';
        return 'other';
    }
}