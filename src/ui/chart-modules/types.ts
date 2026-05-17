export type ViewRange = 'week' | 'month' | 'all';
export type ChartViewMode = 'activity' | 'tag';
export type ComparisonMode = 'previousWeek' | 'previousMonth';

export class DateRangeCalculator {
    static getWeekStart(date: Date, offset: number = 0): Date {
        const d = new Date(date);
        d.setDate(d.getDate() + (offset * 7));
        const day = d.getDay();
        const diff = d.getDate() - day + (day === 0 ? -6 : 1);
        const start = new Date(d.setDate(diff));
        start.setHours(0, 0, 0, 0);
        return start;
    }

    static getWeekEnd(date: Date, offset: number = 0): Date {
        const start = DateRangeCalculator.getWeekStart(date, offset);
        const end = new Date(start);
        end.setDate(start.getDate() + 6);
        end.setHours(23, 59, 59, 999);
        return end;
    }

    static formatDateShort(date: Date): string {
        const month = (date.getMonth() + 1).toString().padStart(2, '0');
        const day = date.getDate().toString().padStart(2, '0');
        return `${month}/${day}`;
    }

    static calculateDateRangeWithOffset(
        range: ViewRange,
        weekOffset: number,
        monthOffset: number
    ): { start: Date; end: Date } | null {
        const today = new Date();

        if (range === 'week') {
            return {
                start: DateRangeCalculator.getWeekStart(today, weekOffset),
                end: DateRangeCalculator.getWeekEnd(today, weekOffset)
            };
        }

        if (range === 'month') {
            const year = today.getFullYear();
            const month = today.getMonth() + monthOffset;
            const firstDay = new Date(year, month, 1);
            firstDay.setHours(0, 0, 0, 0);
            const lastDay = new Date(year, month + 1, 0);
            lastDay.setHours(23, 59, 59, 999);
            return { start: firstDay, end: lastDay };
        }

        return null;
    }

    static getRangeDisplayText(
        range: ViewRange,
        weekOffset: number,
        monthOffset: number
    ): string {
        const today = new Date();

        if (range === 'week') {
            const weekStart = DateRangeCalculator.getWeekStart(today, weekOffset);
            const weekEnd = DateRangeCalculator.getWeekEnd(today, weekOffset);
            const startStr = DateRangeCalculator.formatDateShort(weekStart);
            const endStr = DateRangeCalculator.formatDateShort(weekEnd);
            const weekLabel = weekOffset === 0 ? '(本周)' :
                             weekOffset === -1 ? '(上周)' :
                             weekOffset === 1 ? '(下周)' :
                             `(${weekOffset > 0 ? '+' : ''}${weekOffset}周)`;
            return `📅 ${startStr} - ${endStr} ${weekLabel}`;
        }

        if (range === 'month') {
            const targetMonth = new Date(today.getFullYear(), today.getMonth() + monthOffset, 1);
            const year = targetMonth.getFullYear();
            const month = targetMonth.getMonth() + 1;
            const monthLabel = monthOffset === 0 ? '(本月)' :
                              monthOffset < 0 ? `(${Math.abs(monthOffset)}个月前)` :
                              `(${monthOffset}个月后)`;
            return `📆 ${year}年${month}月 ${monthLabel}`;
        }

        return '📊 全部';
    }

    static getPreviousPeriodDateRange(
        range: ViewRange,
        comparisonType: ComparisonMode,
        currentDateRange?: { start: Date; end: Date }
    ): { start: Date; end: Date } | null {
        if (currentDateRange) {
            const currentStart = new Date(currentDateRange.start);
            const currentEnd = new Date(currentDateRange.end);

            if (comparisonType === 'previousWeek') {
                const prevStart = new Date(currentStart);
                prevStart.setDate(currentStart.getDate() - 7);
                const prevEnd = new Date(currentEnd);
                prevEnd.setDate(currentEnd.getDate() - 7);
                return { start: prevStart, end: prevEnd };
            } else if (comparisonType === 'previousMonth') {
                const prevStart = new Date(currentStart.getFullYear(), currentStart.getMonth() - 1, 1);
                prevStart.setHours(0, 0, 0, 0);
                const prevEnd = new Date(currentStart.getFullYear(), currentStart.getMonth(), 0);
                prevEnd.setHours(23, 59, 59, 999);
                return { start: prevStart, end: prevEnd };
            }
            return null;
        }

        const now = new Date();

        if (comparisonType === 'previousWeek') {
            const thisWeekStart = DateRangeCalculator.getWeekStart(now, 0);
            const lastWeekStart = new Date(thisWeekStart);
            lastWeekStart.setDate(thisWeekStart.getDate() - 7);
            lastWeekStart.setHours(0, 0, 0, 0);
            const lastWeekEnd = new Date(lastWeekStart);
            lastWeekEnd.setDate(lastWeekStart.getDate() + 6);
            lastWeekEnd.setHours(23, 59, 59, 999);
            return { start: lastWeekStart, end: lastWeekEnd };
        } else if (comparisonType === 'previousMonth') {
            const lastMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
            lastMonthStart.setHours(0, 0, 0, 0);
            const lastMonthEnd = new Date(now.getFullYear(), now.getMonth(), 0);
            lastMonthEnd.setHours(23, 59, 59, 999);
            return { start: lastMonthStart, end: lastMonthEnd };
        }

        return null;
    }

    static formatDateChinese(date: Date): string {
        const options: Intl.DateTimeFormatOptions = {
            year: 'numeric',
            month: 'long',
            day: 'numeric',
            weekday: 'long'
        };
        return date.toLocaleDateString('zh-CN', options);
    }

    static formatMinutesToReadable(minutes: number): string {
        if (minutes <= 0) return '0m';
        const hours = Math.floor(minutes / 60);
        const mins = minutes % 60;
        if (hours === 0) return `${mins}m`;
        if (mins === 0) return `${hours}h`;
        return `${hours}h ${mins}m`;
    }

    static formatTimeSpent(minutes: number): string {
        if (minutes < 60) return `${minutes}m`;
        const hours = Math.floor(minutes / 60);
        const mins = minutes % 60;
        return mins === 0 ? `${hours}h` : `${hours}h${mins}m`;
    }
}
