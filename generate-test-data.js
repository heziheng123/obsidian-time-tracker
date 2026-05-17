const fs = require('fs');

function generateTestData(startDateStr, endDateStr) {
    const activities = ['工作', '学习', '运动', '娱乐', '阅读', '社交'];
    const entries = [];
    
    const startDate = new Date(startDateStr);
    const endDate = new Date(endDateStr);
    
    const currentDate = new Date(startDate);
    while (currentDate <= endDate) {
        const dateStr = currentDate.toISOString().split('T')[0];
        
        const dayOfWeek = currentDate.getDay();
        const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
        
        const numActivities = isWeekend 
            ? Math.floor(Math.random() * 3) + 2  
            : Math.floor(Math.random() * 4) + 2;
        
        const shuffledActivities = [...activities].sort(() => Math.random() - 0.5);
        
        for (let j = 0; j < numActivities; j++) {
            const activity = shuffledActivities[j];
            
            let baseDuration;
            switch (activity) {
                case '工作':
                    baseDuration = isWeekend ? 60 : 240 + Math.random() * 180;
                    break;
                case '学习':
                    baseDuration = isWeekend ? 90 + Math.random() * 120 : 60 + Math.random() * 90;
                    break;
                case '运动':
                    baseDuration = isWeekend ? 45 + Math.random() * 45 : 20 + Math.random() * 30;
                    break;
                case '娱乐':
                    baseDuration = isWeekend ? 120 + Math.random() * 120 : 30 + Math.random() * 60;
                    break;
                case '阅读':
                    baseDuration = 30 + Math.random() * 60;
                    break;
                case '社交':
                    baseDuration = isWeekend ? 60 + Math.random() * 60 : 15 + Math.random() * 30;
                    break;
                default:
                    baseDuration = 60;
            }
            
            const duration = Math.round(baseDuration);
            
            if (duration > 10) {
                const useBreakdown = activity === '学习' && Math.random() > 0.5;
                
                if (useBreakdown) {
                    const tags = ['#数学', '#英语', '#编程', '#阅读'];
                    const numTags = Math.floor(Math.random() * 2) + 1;
                    const selectedTags = tags.sort(() => Math.random() - 0.5).slice(0, numTags);
                    
                    const breakdown = selectedTags.map(tag => ({
                        tag,
                        duration: Math.round(duration / numTags * (0.7 + Math.random() * 0.6)),
                        note: `${activity} - ${tag.replace('#', '')}`
                    }));
                    
                    entries.push({
                        date: dateStr,
                        activity,
                        duration: breakdown.reduce((sum, item) => sum + item.duration, 0),
                        timestamp: new Date(dateStr).getTime(),
                        type: 'breakdown',
                        breakdown
                    });
                } else {
                    entries.push({
                        date: dateStr,
                        activity,
                        duration,
                        timestamp: new Date(dateStr).getTime(),
                        type: 'simple',
                        tags: []
                    });
                }
            }
        }
        
        currentDate.setDate(currentDate.getDate() + 1);
    }
    
    return {
        entries,
        activities,
        tags: ['#数学', '#英语', '#编程', '#阅读']
    };
}

const testData = generateTestData('2026-04-06', '2027-04-06');

console.log(`Generated ${testData.entries.length} time entries spanning 300 days`);
console.log(`Date range: ${testData.entries[0].date} to ${testData.entries[testData.entries.length - 1].date}`);
console.log(`Activities: ${testData.activities.join(', ')}`);

fs.writeFileSync(
    'time-tracker-data.json',
    JSON.stringify(testData, null, 2),
    'utf-8'
);

console.log('\n✅ Data saved to: time-tracker-data.json');
console.log('\n📊 Statistics:');
const byActivity = {};
testData.entries.forEach(e => {
    byActivity[e.activity] = (byActivity[e.activity] || 0) + e.duration;
});
Object.entries(byActivity).sort((a, b) => b[1] - a[1]).forEach(([act, dur]) => {
    console.log(`   ${act}: ${Math.round(dur / 60)}h ${dur % 60}m total`);
});
