import type { DayPlan, WeekPlan, Exercise } from './types';

const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function dayStatusEmoji(day: DayPlan): string {
  if (day.type === 'rest' || day.type === 'active_recovery') return '💤';
  if (day.completed) return '✅';
  if (day.adapted) return '🔄';
  return '⬜';
}

export function formatWeekOverview(week: WeekPlan, rollingFatigue: number): string {
  const lines: string[] = [
    `📅 *WEEK ${week.blockWeek}*`,
    '',
  ];

  for (const day of week.days) {
    const name = DAY_NAMES[day.dayNumber - 1];
    const emoji = dayStatusEmoji(day);
    const adaptedNote = day.adapted && !day.completed ? ' _(adapted)_' : '';
    lines.push(`${emoji} ${name} — ${day.label}${adaptedNote}`);
  }

  const fatigueLabel =
    rollingFatigue > 7.5
      ? '🔴 cooked fr fr'
      : rollingFatigue > 5.5
      ? '🟡 you getting there'
      : '🟢 you alive bro';

  lines.push('');
  lines.push(`Rolling fatigue: ${rollingFatigue} — ${fatigueLabel}`);

  return lines.join('\n');
}

export function formatTodayWorkout(day: DayPlan): string {
  if (day.type === 'rest') {
    return `💤 *REST DAY*\n\n${day.coachRant}`;
  }
  if (day.type === 'active_recovery') {
    return `🚶 *ACTIVE RECOVERY*\n\n${day.coachRant}\n\n_Light walk, stretch, foam roll. No heroics._`;
  }

  const lines: string[] = [
    `🏋️ *${day.label.toUpperCase()}*`,
    `_${day.coachRant}_`,
    '',
  ];

  day.exercises.forEach((ex, i) => {
    lines.push(formatExercise(i + 1, ex));
  });

  return lines.join('\n');
}

function formatExercise(num: number, ex: Exercise): string {
  const lines = [
    `*${num}. ${ex.name}*`,
    `   ${ex.sets}×${ex.reps} @ RPE ${ex.rpe} | Rest: ${ex.rest}`,
  ];
  if (ex.weightHint) lines.push(`   📊 ${ex.weightHint}`);
  if (ex.notes) lines.push(`   💡 ${ex.notes}`);
  lines.push('');
  return lines.join('\n');
}

export function formatNewWeekAnnouncement(week: WeekPlan): string {
  const lines: string[] = [
    `🗓 *NEW WEEK LOADED*`,
    '',
    `_${week.openingRant}_`,
    '',
    `*Objective:* ${week.weeklyObjective}`,
    '',
  ];

  for (const day of week.days) {
    const name = DAY_NAMES[day.dayNumber - 1];
    const icon = day.type === 'training' ? '🏋️' : '💤';
    lines.push(`${icon} ${name} — ${day.label}`);
  }

  lines.push('');
  lines.push('_Use /today to see your first workout._');

  return lines.join('\n');
}
