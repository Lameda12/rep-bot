import type { CheckIn, DeloadSignals, UserState } from './types';

export function parseSorenessCount(raw: string): number {
  const cleaned = raw.trim().toLowerCase();
  if (['none', '', 'no', 'nope', 'nah', 'nothing'].includes(cleaned)) return 0;
  return cleaned.split(',').filter((s) => s.trim().length > 0).length;
}

export function dailyFatigueScore(c: CheckIn): number {
  const sleepDebt = Math.max(0, (7 - c.sleep) * 0.5);
  const sorenessPenalty = Math.min(c.sorenessCount * 0.3, 1.5);
  const skipPenalty = c.completedYesterday ? 0 : 0.5;
  return c.cooked + sleepDebt + sorenessPenalty + skipPenalty;
}

// Rolling 7-day weighted average.
// Last 3 check-ins weighted 2x, older ones 1x.
// Denominator = sum of all weights (varies with check-in count).
export function rollingFatigue(checkIns: CheckIn[]): number {
  const last7 = checkIns.slice(-7);
  if (last7.length === 0) return 0;
  const n = last7.length;
  const weights = last7.map((_, i) => (i >= n - 3 ? 2 : 1));
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  const weightedSum = last7.reduce((sum, c, i) => sum + c.fatigueScore * weights[i], 0);
  return weightedSum / totalWeight;
}

function countConsecutiveDaysAbove(checkIns: CheckIn[], threshold: number): number {
  let count = 0;
  for (let i = checkIns.length - 1; i >= 0; i--) {
    if (checkIns[i].fatigueScore >= threshold) count++;
    else break;
  }
  return count;
}

function isMonotonicallyIncreasing(values: number[]): boolean {
  return values.every((v, i) => i === 0 || v >= values[i - 1]);
}

export function computeDeloadSignals(state: UserState): DeloadSignals {
  const recent = state.checkIns.slice(-14);
  const rolling = rollingFatigue(recent);
  const consecutive = countConsecutiveDaysAbove(recent, 8);
  const weeklyAvgs = state.weekSummaries
    .slice(-state.blockWeekCounter)
    .map((w) => w.avgFatigueScore);
  const trendingUp =
    weeklyAvgs.length >= 3 && isMonotonicallyIncreasing(weeklyAvgs.slice(-3));

  return {
    rollingFatigueHigh: rolling > 7.5,
    rollingFatigueValue: Math.round(rolling * 10) / 10,
    consecutiveHighDays: consecutive,
    blockFatigueTrending: trendingUp,
    blockWeekCounter: state.blockWeekCounter,
    weeklyAverages: weeklyAvgs,
  };
}

export function computeWeekAvgFatigue(checkIns: CheckIn[]): number {
  if (checkIns.length === 0) return 0;
  const sum = checkIns.reduce((acc, c) => acc + c.fatigueScore, 0);
  return Math.round((sum / checkIns.length) * 10) / 10;
}
