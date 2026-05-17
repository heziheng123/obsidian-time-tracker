/**
 * 智能时长解析工具
 * 支持多种格式输入并转换为分钟数
 */

export class DurationParser {
    /**
     * 解析智能时长字符串，返回分钟数
     * 
     * 支持的格式：
     * - "90" → 90 分钟
     * - "1h30m" → 90 分钟
     * - "1 小时 30 分钟" → 90 分钟
     * - "1h" → 60 分钟
     * - "30m" → 30 分钟
     * - "1.5h" → 90 分钟
     * - "一个半小时" → 90 分钟
     * - "两小时" → 120 分钟
     * 
     * @param input 时长字符串
     * @returns 分钟数（整数）
     */
    static parse(input: string): number {
        if (!input || input.trim() === '') {
            return 0;
        }

        const str = input.trim().toLowerCase();

        // 尝试纯数字（默认分钟）
        if (/^\d+$/.test(str)) {
            return parseInt(str, 10);
        }

        // 尝试小数格式（如 1.5h）
        const decimalMatch = str.match(/^(\d+\.?\d*)\s*h$/);
        if (decimalMatch) {
            return Math.round(parseFloat(decimalMatch[1]) * 60);
        }

        // 尝试复合格式（如 1h30m, 1 小时 30 分钟）
        const complexPattern = /^(?:(\d+\.?\d*)\s*h(?:our)?s?)?\s*(?:(\d+\.?\d*)\s*m(?:in)?s?)?$/;
        const match = str.match(complexPattern);
        
        if (match && (match[1] || match[2])) {
            const hours = match[1] ? parseFloat(match[1]) : 0;
            const minutes = match[2] ? parseFloat(match[2]) : 0;
            return Math.round(hours * 60 + minutes);
        }

        // 尝试中文格式（如 1 小时 30 分钟）
        const chinesePattern = /(?:(\d+\.?\d*)\s*小时?)?(?:(\d+\.?\d*)\s*分钟?)?/;
        const chineseMatch = str.match(chinesePattern);
        
        if (chineseMatch && (chineseMatch[1] || chineseMatch[2])) {
            const hours = chineseMatch[1] ? parseFloat(chineseMatch[1]) : 0;
            const minutes = chineseMatch[2] ? parseFloat(chineseMatch[2]) : 0;
            return Math.round(hours * 60 + minutes);
        }

        // 尝试中文数字（如 "一个半小时"、"两小时"）
        const chineseNumberMap: Record<string, number> = {
            '半': 0.5,
            '一': 1,
            '两': 2,
            '二': 2,
            '三': 3,
            '四': 4,
            '五': 5,
            '六': 6,
            '七': 7,
            '八': 8,
            '九': 9,
            '十': 10,
            '十一': 11,
            '十二': 12,
            '十三': 13,
            '十四': 14,
            '十五': 15,
            '十六': 16,
            '十七': 17,
            '十八': 18,
            '十九': 19,
            '二十': 20,
            '廿一': 21,
            '廿二': 22,
            '廿三': 23,
            '廿四': 24,
            '三十': 30,
            '四十': 40,
            '五十': 50,
            '六十': 60,
            '七十': 70,
            '八十': 80,
            '九十': 90,
            '一百': 100
        };

        const parseChineseNumber = (s: string): number => {
            if (chineseNumberMap[s] !== undefined) return chineseNumberMap[s];

            const hundredMatch = s.match(/^([一两二三四五六七八九]+)百([一两二三四五六七八九十]+)?$/);
            if (hundredMatch) {
                const hundreds = chineseNumberMap[hundredMatch[1]] || 0;
                const rest = hundredMatch[2] ? parseChineseNumber(hundredMatch[2]) : 0;
                return hundreds * 100 + rest;
            }

            const m = s.match(/^([一两二三四五六七八九十]+)十([一两二三四五六七八九]?)$/);
            if (m) {
                const tens = chineseNumberMap[m[1]] || 0;
                const ones = m[2] ? (chineseNumberMap[m[2]] || 0) : 0;
                return tens * 10 + ones;
            }
            return 0;
        };

        // "半小时" → 30 分钟
        if (str === '半小时') {
            return 30;
        }

        // "X个半小时" → (X+0.5)小时
        if (str.includes('个半小时')) {
            const numMatch = str.match(/([一两三四五六七八九十]+)个半小时/);
            if (numMatch) {
                const num = parseChineseNumber(numMatch[1]);
                if (num > 0) {
                    return Math.round((num + 0.5) * 60);
                }
            }
        }

        const halfHourPattern = /([一两三四五六七八九十]+)\s*小时半/;
        const halfHourMatch = str.match(halfHourPattern);
        if (halfHourMatch) {
            const num = parseChineseNumber(halfHourMatch[1]);
            if (num > 0) {
                return Math.round((num + 0.5) * 60);
            }
        }

        const fullChinesePattern = /([一两三四五六七八九十]+)\s*小时\s*([一两三四五六七八九十半]+)\s*分钟?/;
        const fullChineseMatch = str.match(fullChinesePattern);
        if (fullChineseMatch) {
            const hours = parseChineseNumber(fullChineseMatch[1]);
            const minutes = parseChineseNumber(fullChineseMatch[2]);
            if (hours > 0 || minutes > 0) {
                return Math.round(hours * 60 + minutes);
            }
        }

        const chineseHourPattern = /([一两三四五六七八九十]+)\s*小时?/;
        const chineseHourMatch = str.match(chineseHourPattern);
        if (chineseHourMatch) {
            const hours = parseChineseNumber(chineseHourMatch[1]);
            if (hours > 0) {
                const remaining = str.slice(chineseHourMatch.index! + chineseHourMatch[0].length);
                const minMatch = remaining.match(/^\s*([一两三四五六七八九十半]+)\s*分钟?/);
                const minutes = minMatch ? parseChineseNumber(minMatch[1]) : 0;
                return Math.round(hours * 60 + minutes);
            }
        }

        const chineseMinPattern = /([一两三四五六七八九十半]+)\s*分钟?/;
        const chineseMinMatch = str.match(chineseMinPattern);
        if (chineseMinMatch) {
            const minutes = parseChineseNumber(chineseMinMatch[1]);
            if (minutes > 0) {
                return Math.round(minutes);
            }
        }

        // 无法解析，返回 0
        return 0;
    }

    /**
     * 将分钟数格式化为可读字符串
     * 
     * @param minutes 分钟数
     * @param format 格式类型：'short' | 'long' | 'chinese'
     * @returns 格式化后的字符串
     */
    static format(minutes: number, format: 'short' | 'long' | 'chinese' = 'short'): string {
        if (minutes <= 0) {
            return format === 'chinese' ? '0 分钟' : '0m';
        }

        const h = Math.floor(minutes / 60);
        const m = minutes % 60;

        switch (format) {
            case 'short':
                if (h > 0 && m > 0) {
                    return `${h}h${m}m`;
                } else if (h > 0) {
                    return `${h}h`;
                } else {
                    return `${m}m`;
                }

            case 'long':
                if (h > 0 && m > 0) {
                    return `${h} hour${h > 1 ? 's' : ''} ${m} minute${m > 1 ? 's' : ''}`;
                } else if (h > 0) {
                    return `${h} hour${h > 1 ? 's' : ''}`;
                } else {
                    return `${m} minute${m > 1 ? 's' : ''}`;
                }

            case 'chinese':
                if (h > 0 && m > 0) {
                    return `${h}小时${m}分钟`;
                } else if (h > 0) {
                    return `${h}小时`;
                } else {
                    return `${m}分钟`;
                }

            default:
                return `${minutes}m`;
        }
    }

    /**
     * 验证输入是否可以解析为有效时长
     * 
     * @param input 时长字符串
     * @returns 是否有效
     */
    static isValid(input: string): boolean {
        return this.parse(input) > 0;
    }

    /**
     * 获取解析示例（用于帮助提示）
     */
    static getExamples(): string[] {
        return [
            '90 → 90 分钟',
            '1h30m → 90 分钟',
            '1 小时 30 分钟 → 90 分钟',
            '1.5h → 90 分钟',
            '一个半小时 → 90 分钟'
        ];
    }
}
