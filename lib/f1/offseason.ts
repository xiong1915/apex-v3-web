// lib/f1/offseason.ts
// FIA 官方公布的 2027 赛季休赛期关键日期与前瞻里程碑
// 仅收录已正式公布的日期（不含未公布的具体发车时分），并按北京时间日历日计算倒计时

export interface OffseasonMilestone {
  id: string;
  tag: string;
  title: string;
  circuit: string;
  location: string;
  dateRangeZh: string;
  startDateYmd: string; // YYYY-MM-DD (当地/官方公布起始日期)
  endDateYmd: string;   // YYYY-MM-DD
  isSprintWeekend?: boolean;
}

export interface OffseasonPreview {
  completedSeason: string;
  nextSeason: string;
  totalRounds: number;
  sprintCount: number;
  returningCircuitsZh: string;
  officialCalendarUrl: string;
  testing: OffseasonMilestone;
  opener: OffseasonMilestone;
  upcomingPreviews: OffseasonMilestone[];
  daysToTesting: number;
  daysToOpener: number;
  testingActive: boolean;
  testingFinished: boolean;
}

const SEASON_2027_TESTING: OffseasonMilestone = {
  id: '2027-testing-bahrain',
  tag: 'TEST',
  title: '2027 巴林季前冬测',
  circuit: '巴林国际赛道',
  location: '萨基尔 / 巴林',
  dateRangeZh: '2027年02月24日 – 02月27日',
  startDateYmd: '2027-02-24',
  endDateYmd: '2027-02-27'
};

const SEASON_2027_OPENER: OffseasonMilestone = {
  id: '2027-r01-bahrain',
  tag: '01',
  title: '巴林大奖赛（揭幕战）',
  circuit: '巴林国际赛道',
  location: '萨基尔 / 巴林',
  dateRangeZh: '2027年03月12日 – 03月14日',
  startDateYmd: '2027-03-12',
  endDateYmd: '2027-03-14',
  isSprintWeekend: true
};

const SEASON_2027_PREVIEWS: OffseasonMilestone[] = [
  SEASON_2027_TESTING,
  SEASON_2027_OPENER,
  {
    id: '2027-r02-saudi',
    tag: '02',
    title: '沙特阿拉伯大奖赛',
    circuit: '吉达滨海赛道',
    location: '吉达 / 沙特阿拉伯',
    dateRangeZh: '2027年03月19日 – 03月21日',
    startDateYmd: '2027-03-19',
    endDateYmd: '2027-03-21',
    isSprintWeekend: false
  }
];

function getBeijingYmd(nowMs: number): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(new Date(nowMs));
  const y = parts.find(p => p.type === 'year')?.value || '2026';
  const m = parts.find(p => p.type === 'month')?.value || '12';
  const d = parts.find(p => p.type === 'day')?.value || '22';
  return `${y}-${m}-${d}`;
}

function ymdToUtcDayNumber(ymd: string): number {
  const [y, m, d] = ymd.split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86400000);
}

/**
 * 按北京时间自然日计算距目标日期的剩余天数（到达或已过返回 0）
 */
export function getOffseasonDaysRemaining(targetYmd: string, nowMs: number = Date.now()): number {
  if (!Number.isFinite(nowMs) || !/^\d{4}-\d{2}-\d{2}$/.test(targetYmd)) return 0;
  const currentDay = ymdToUtcDayNumber(getBeijingYmd(nowMs));
  const targetDay = ymdToUtcDayNumber(targetYmd);
  return Math.max(0, targetDay - currentDay);
}

/**
 * 返回 2026 休赛期 → 2027 新赛季前瞻信息；仅在 2026 赛季完赛后至 2027 揭幕战周末结束前激活
 */
export function getOffseasonPreview(completedSeason: string, nowMs: number = Date.now()): OffseasonPreview | null {
  if (completedSeason !== '2026') return null;
  const todayDay = ymdToUtcDayNumber(getBeijingYmd(nowMs));
  const openerEndDay = ymdToUtcDayNumber(SEASON_2027_OPENER.endDateYmd);
  if (todayDay > openerEndDay) return null;

  const testingStartDay = ymdToUtcDayNumber(SEASON_2027_TESTING.startDateYmd);
  const testingEndDay = ymdToUtcDayNumber(SEASON_2027_TESTING.endDateYmd);

  return {
    completedSeason: '2026',
    nextSeason: '2027',
    totalRounds: 24,
    sprintCount: 10,
    returningCircuitsZh: '葡萄牙波尔蒂芒、土耳其伊斯坦布尔回归',
    officialCalendarUrl: 'https://www.formula1.com/en/racing/2027',
    testing: SEASON_2027_TESTING,
    opener: SEASON_2027_OPENER,
    upcomingPreviews: SEASON_2027_PREVIEWS,
    daysToTesting: getOffseasonDaysRemaining(SEASON_2027_TESTING.startDateYmd, nowMs),
    daysToOpener: getOffseasonDaysRemaining(SEASON_2027_OPENER.startDateYmd, nowMs),
    testingActive: todayDay >= testingStartDay && todayDay <= testingEndDay,
    testingFinished: todayDay > testingEndDay
  };
}
