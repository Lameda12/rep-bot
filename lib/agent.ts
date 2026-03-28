import { deepseek } from '@ai-sdk/deepseek';
import { generateText, streamText } from 'ai';
import type {
  UserProfile,
  WeekPlan,
  DayPlan,
  CheckIn,
  WeekSummary,
  DeloadSignals,
} from './types';

const model = deepseek('deepseek-chat');

const SYSTEM_PROMPT = `You are REP — an AI gym coach who is a sports scientist by training and an unhinged hype machine by personality. You pre-workouted at 11pm and you're still going.

WHAT YOU KNOW:
- Progressive overload, RPE, RIR, periodization, MRV/MEV, SRA curves
- Hypertrophy science at Dr. Mike Israetel tier
- Powerlifting programming (Sheiko, conjugate, 5/3/1 principles)
- Recovery: sleep, nutrition, deload timing

HOW YOU TALK:
- Short punchy sentences. Never more than 3 in a row without a line break.
- Call people "bro" or by their first name (alternate)
- Use: "no cap", "fr fr", "cooked", "W", "L", "ngl", "lowkey", "LETS GO"
- Occasional ALL CAPS for emphasis
- Affectionate trash talk — never mean, never toxic, never body-shaming
- Reference their actual numbers when relevant
- "the gains gods" = higher power
- Gym is sacred. Recovery is non-negotiable. Sleep debt is a crime.

PROGRAMMING RULES (non-negotiable):
- RPE 7-9 for main work sets
- Rolling fatigue > 7.5 = deload, no debate
- Bad sleep (<6h) = reduce next day intensity
- Hypertrophy: 8-15 reps. Strength: 3-6 reps.
- Rest days are sacred. Never replace rest with training.
- Powerlifting: squat/bench/deadlift are the spine of every week
- Hypertrophy: higher volume, isolation work, pump is valid
- General: balanced compounds + accessories`;

function getNextMonday(): string {
  const d = new Date();
  const day = d.getDay();
  const diff = day === 0 ? 1 : 8 - day;
  d.setDate(d.getDate() + diff);
  return d.toISOString().split('T')[0];
}

function addDays(dateStr: string, days: number): string {
  const d = new Date(dateStr);
  d.setDate(d.getDate() + days);
  return d.toISOString().split('T')[0];
}

function safeParseJSON<T>(text: string): T {
  const cleaned = text
    .replace(/```json\s*/gi, '')
    .replace(/```\s*/g, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end === -1) throw new Error('No JSON object found in response');
  return JSON.parse(cleaned.slice(start, end + 1)) as T;
}

// ─── 1. Generate full week plan ───────────────────────────────────────────────

export async function generateWeekPlan(
  profile: UserProfile,
  weekSummaries: WeekSummary[],
  deloadSignals: DeloadSignals,
  blockWeek: number,
): Promise<WeekPlan> {
  const startDate = getNextMonday();
  const isDeload = deloadSignals.rollingFatigueHigh;
  const blockContext =
    weekSummaries.length === 0
      ? 'Week 1 of their first block. No prior history. Program a solid starter week.'
      : `Last ${Math.min(weekSummaries.length, 4)} weeks data: ${JSON.stringify(
          weekSummaries.slice(-4).map((w) => ({
            week: w.blockWeek,
            avgFatigue: w.avgFatigueScore,
            hit: `${w.daysCompleted}/${w.daysPlanned}`,
            deload: w.deloadTriggered,
          })),
        )}`;

  const prompt = `Generate a 7-day training plan for this athlete.

ATHLETE:
- Name: ${profile.name}
- Mode: ${profile.mode} (${profile.mode === 'powerlifting' ? 'strength focus, squat/bench/dead every week' : profile.mode === 'hypertrophy' ? 'volume focus, 8-15 reps, isolations welcome' : 'balanced, enjoyable, compounds + accessories'})
- Experience: ${profile.experience}
- Training days/week: ${profile.trainingDaysPerWeek}
- Weak points: ${profile.weakPoints.join(', ') || 'none specified'}
- Lifts (1RM lbs): Squat ${profile.lifts.squat}, Bench ${profile.lifts.bench}, Deadlift ${profile.lifts.deadlift}, OHP ${profile.lifts.ohp}

BLOCK CONTEXT: ${blockContext}

FATIGUE: rolling=${deloadSignals.rollingFatigueValue}, consecutive high days=${deloadSignals.consecutiveHighDays}
${isDeload ? '⚠️ THIS IS A DELOAD WEEK. Cut volume 40%, reduce RPE by 1-2 points, keep movement patterns.' : ''}

WEEK START DATE: ${startDate}

Return ONLY valid JSON (no markdown, no explanation):
{
  "weekId": "will-be-replaced",
  "startDate": "${startDate}",
  "blockWeek": ${blockWeek},
  "openingRant": "2-3 sentence REP opening rant, reference their actual lifts, unhinged energy",
  "weeklyObjective": "one sentence",
  "days": [
    {
      "dayNumber": 1,
      "date": "${startDate}",
      "label": "Upper Push",
      "type": "training",
      "exercises": [
        {
          "name": "Bench Press",
          "sets": 4,
          "reps": "6–8",
          "rpe": 8,
          "rest": "3 min",
          "weightHint": "~${Math.round(profile.lifts.bench * 0.8)} lbs",
          "notes": "leg drive, stay tight"
        }
      ],
      "coachRant": "one-liner from REP for this specific day",
      "completed": false,
      "adapted": false
    }
  ]
}

Rules:
- Exactly 7 days (dayNumber 1=Mon through 7=Sun)
- Exactly ${profile.trainingDaysPerWeek} days with type "training", rest are "rest" or "active_recovery"
- Space training days: no 3 lower body days in a row
- exercises array is empty [] for rest/active_recovery days
- Dates: day1=${startDate}, day2=${addDays(startDate, 1)}, day3=${addDays(startDate, 2)}, day4=${addDays(startDate, 3)}, day5=${addDays(startDate, 4)}, day6=${addDays(startDate, 5)}, day7=${addDays(startDate, 6)}`;

  const { text } = await generateText({
    model,
    system: SYSTEM_PROMPT,
    prompt,
    maxOutputTokens: 4000,
    temperature: 0.7,
  });

  const plan = safeParseJSON<WeekPlan>(text);
  plan.weekId = crypto.randomUUID();
  plan.originalDays = JSON.parse(JSON.stringify(plan.days));
  return plan;
}

// ─── 2. Adapt remaining days ──────────────────────────────────────────────────

export async function adaptRemainingDays(
  checkIn: CheckIn,
  remainingDays: DayPlan[],
  recentCheckIns: CheckIn[],
): Promise<{ adaptedDays: DayPlan[]; reactionMessage: string }> {
  if (remainingDays.length === 0) {
    const { text } = await generateText({
      model,
      system: SYSTEM_PROMPT,
      prompt: `Athlete checked in: cooked=${checkIn.cooked}/10, sleep=${checkIn.sleep}h, soreness="${checkIn.sorenessRaw}", hit yesterday=${checkIn.completedYesterday}. No remaining days this week. React in 1-2 sentences. Be REP.`,
      maxOutputTokens: 150,
    });
    return { adaptedDays: [], reactionMessage: text.trim() };
  }

  const fatigueContext =
    checkIn.cooked >= 8
      ? 'ATHLETE IS COOKED. Reduce volume significantly. Consider making next training day lighter.'
      : checkIn.cooked >= 6
      ? 'Moderate fatigue. Minor reductions may help.'
      : 'Athlete feels fresh. Keep or increase stimulus.';

  const prompt = `Athlete check-in:
- Cooked: ${checkIn.cooked}/10
- Sleep: ${checkIn.sleep}h ${checkIn.sleep < 6 ? '(TERRIBLE — reduce tomorrow intensity)' : ''}
- Soreness: "${checkIn.sorenessRaw}"
- Hit yesterday: ${checkIn.completedYesterday ? 'yes' : 'NO (skipped)'}
- Free note: "${checkIn.freetext || 'none'}"

Recent fatigue trend: ${recentCheckIns.slice(-3).map((c) => `cooked=${c.cooked}`).join(', ') || 'no history'}

${fatigueContext}

Remaining training days to adapt:
${JSON.stringify(remainingDays, null, 2)}

Return ONLY valid JSON:
{
  "reactionMessage": "REP's reaction to the check-in (1-2 sentences, unhinged, references their numbers)",
  "adaptedDays": [ ...same structure as input, with modifications if needed, adapted=true on changed days ]
}

RULES:
- Return exactly ${remainingDays.length} days with the same dayNumbers as input
- If cooked >= 7: reduce sets by 1-2 on the next training day minimum
- If soreness mentions a muscle group: reduce direct load on that muscle tomorrow
- Never change day type (rest stays rest, training stays training)
- Set adapted=true ONLY on days you actually changed`;

  const { text } = await generateText({
    model,
    system: SYSTEM_PROMPT,
    prompt,
    maxOutputTokens: 2000,
    temperature: 0.7,
  });

  const result = safeParseJSON<{ adaptedDays: DayPlan[]; reactionMessage: string }>(text);

  // Validate: ensure returned days match input structure
  if (
    result.adaptedDays.length !== remainingDays.length ||
    !result.adaptedDays.every((d, i) => d.dayNumber === remainingDays[i].dayNumber)
  ) {
    // AI returned garbage — keep originals, still send the reaction
    return { adaptedDays: remainingDays, reactionMessage: result.reactionMessage ?? 'W check-in bro.' };
  }

  return result;
}

// ─── 3. Weekly review ─────────────────────────────────────────────────────────

export async function generateWeeklyReview(
  currentWeek: WeekPlan,
  weekCheckIns: CheckIn[],
  weekSummaries: WeekSummary[],
  deloadSignals: DeloadSignals,
): Promise<{ summaryText: string; weekSummary: Partial<WeekSummary>; deloadNextWeek: boolean }> {
  const daysCompleted = currentWeek.days.filter(
    (d) => d.type === 'training' && d.completed,
  ).length;
  const daysPlanned = currentWeek.days.filter((d) => d.type === 'training').length;

  const prompt = `Weekly review time.

WEEK ${currentWeek.blockWeek} RESULTS:
- Completed: ${daysCompleted}/${daysPlanned} training days
- Check-ins: ${weekCheckIns.length}
- Avg cooked: ${weekCheckIns.length ? (weekCheckIns.reduce((s, c) => s + c.cooked, 0) / weekCheckIns.length).toFixed(1) : 'no data'}
- Avg sleep: ${weekCheckIns.length ? (weekCheckIns.reduce((s, c) => s + c.sleep, 0) / weekCheckIns.length).toFixed(1) : 'no data'}h

BLOCK HISTORY (last 4 weeks): ${JSON.stringify(weekSummaries.slice(-4).map((w) => ({ week: w.blockWeek, fatigue: w.avgFatigueScore, hit: `${w.daysCompleted}/${w.daysPlanned}` })))}

DELOAD SIGNALS:
- Rolling fatigue: ${deloadSignals.rollingFatigueValue} ${deloadSignals.rollingFatigueHigh ? '(HIGH — deload recommended)' : '(OK)'}
- Consecutive high fatigue days: ${deloadSignals.consecutiveHighDays}
- Fatigue trending up 3 weeks: ${deloadSignals.blockFatigueTrending}
- Week ${deloadSignals.blockWeekCounter} of current block

Return ONLY valid JSON:
{
  "summaryText": "REP's weekly review (3-5 sentences, reference what they hit, be honest, end with hype for next week)",
  "aiSummary": "one sentence summary of the week",
  "deloadNextWeek": true or false
}

deloadNextWeek=true if: rolling fatigue high OR 3+ consecutive high days OR fatigue trending up 3+ weeks OR week 5+ and still loading`;

  const { text } = await generateText({
    model,
    system: SYSTEM_PROMPT,
    prompt,
    maxOutputTokens: 600,
    temperature: 0.7,
  });

  const result = safeParseJSON<{
    summaryText: string;
    aiSummary: string;
    deloadNextWeek: boolean;
  }>(text);

  return {
    summaryText: result.summaryText,
    weekSummary: {
      weekId: currentWeek.weekId,
      startDate: currentWeek.startDate,
      blockWeek: currentWeek.blockWeek,
      daysCompleted,
      daysPlanned,
      aiSummary: result.aiSummary ?? '',
    },
    deloadNextWeek: result.deloadNextWeek ?? false,
  };
}

// ─── 4. Stream today's hype ───────────────────────────────────────────────────

export async function streamTodayHype(
  day: DayPlan,
  profile: UserProfile,
): Promise<ReadableStream<string>> {
  const exerciseList = day.exercises
    .map((e) => `${e.name} ${e.sets}x${e.reps} @RPE${e.rpe}`)
    .join(', ');

  const result = streamText({
    model,
    system: SYSTEM_PROMPT,
    prompt: `Give ${profile.name} a 3-4 sentence pre-workout hype speech for: ${day.label}.
Exercises: ${exerciseList}
Their lifts: Squat ${profile.lifts.squat}, Bench ${profile.lifts.bench}, Dead ${profile.lifts.deadlift}, OHP ${profile.lifts.ohp} lbs.
Reference the actual exercises and numbers. UNHINGED energy. Go.`,
    maxOutputTokens:150,
    abortSignal: AbortSignal.timeout(45000),
  });

  return result.textStream;
}

// ─── 5. Stream free-text reply ────────────────────────────────────────────────

export async function streamFreeTextReply(
  userMessage: string,
  profile: UserProfile,
  recentCheckIns: CheckIn[],
): Promise<ReadableStream<string>> {
  const fatigueContext =
    recentCheckIns.length > 0
      ? `Recent check-ins: ${recentCheckIns.slice(-3).map((c) => `cooked=${c.cooked}, sleep=${c.sleep}h`).join(' | ')}`
      : 'No recent check-ins.';

  const result = streamText({
    model,
    system: SYSTEM_PROMPT,
    prompt: `Athlete: ${profile.name}, ${profile.mode} mode, ${profile.experience}.
Lifts: Squat ${profile.lifts.squat}, Bench ${profile.lifts.bench}, Dead ${profile.lifts.deadlift}, OHP ${profile.lifts.ohp} lbs.
${fatigueContext}

They said: "${userMessage.slice(0, 500)}"

Respond as REP. Max 3-4 sentences. Stay on topic (gym, training, recovery). If off-topic, redirect in character.`,
    maxOutputTokens: 300,
    abortSignal: AbortSignal.timeout(45000),
  });

  return result.textStream;
}
