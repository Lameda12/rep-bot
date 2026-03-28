import type { Conversation } from '@grammyjs/conversations';
import type { BotContext } from '../bot';
import { getUser, saveUser } from '../redis';
import { generateWeekPlan } from '../agent';
import { computeDeloadSignals } from '../fatigue';
import { formatNewWeekAnnouncement } from '../format';
import type { UserProfile, UserState } from '../types';

type MyConversation = Conversation<BotContext, BotContext>;

function parseMode(input: string): UserProfile['mode'] | null {
  const s = input.trim().toLowerCase();
  if (s.startsWith('power')) return 'powerlifting';
  if (s.startsWith('hyper') || s.startsWith('body')) return 'hypertrophy';
  if (s.startsWith('gen') || s.startsWith('gen')) return 'general';
  return null;
}

function parseExperience(input: string): UserProfile['experience'] | null {
  const s = input.trim().toLowerCase();
  if (s.startsWith('beg')) return 'beginner';
  if (s.startsWith('int')) return 'intermediate';
  if (s.startsWith('adv')) return 'advanced';
  return null;
}

function parseWeakPoints(input: string): string[] {
  const s = input.trim().toLowerCase();
  if (['none', 'n/a', 'nothing', 'no'].includes(s)) return [];
  return s
    .split(/[,\s]+and\s+|[,]+|\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length > 1);
}

async function askUntilValid<T>(
  conversation: MyConversation,
  ctx: BotContext,
  question: string,
  parse: (input: string) => T | null,
  errorMsg: string,
  maxRetries = 3,
): Promise<T> {
  await ctx.reply(question);
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    const response = await conversation.waitFor('message:text');
    const val = parse(response.message.text);
    if (val !== null) return val;
    await ctx.reply(errorMsg);
  }
  // After max retries, send help and use a default
  await ctx.reply("bro I give up asking — I'll use a default. You can /start again to fix it.");
  const response = await conversation.waitFor('message:text');
  return parse(response.message.text) ?? (null as unknown as T);
}

export async function onboardingConversation(
  conversation: MyConversation,
  ctx: BotContext,
) {
  const telegramId = ctx.from!.id;

  // Block if already onboarded
  const existing = await conversation.external(() => getUser(telegramId));
  if (existing?.onboardingComplete) {
    await ctx.reply("bro you're already set up. Use /today to get your workout. 💪");
    return;
  }

  // ── Name ──────────────────────────────────────────────────────────────────
  await ctx.reply("Yo! I'm REP — your AI gym coach.\n\nNo cap, no fluff, just gains.\n\nWhat's your name?");
  const nameCtx = await conversation.waitFor('message:text');
  const name = nameCtx.message.text.trim().split(' ')[0]; // first name only

  await ctx.reply(`${name}. Aight let's build your program.\n\nWhat's the goal?\n\n*general* — balanced, compounds + accessories\n*powerlifting* — squat/bench/dead is life\n*hypertrophy* — volume, pump, look jacked`, { parse_mode: 'Markdown' });

  // ── Mode ──────────────────────────────────────────────────────────────────
  const mode = await askUntilValid(
    conversation, ctx, '',
    parseMode,
    "bro type: general, powerlifting, or hypertrophy",
  );

  // ── Training days ─────────────────────────────────────────────────────────
  const trainingDaysPerWeek = await askUntilValid(
    conversation, ctx,
    "How many days a week can you train? (3, 4, 5, or 6)",
    (s) => {
      const n = parseInt(s.trim());
      return n >= 3 && n <= 6 ? n : null;
    },
    "bruh just type a number between 3 and 6",
  );

  // ── Lifts ─────────────────────────────────────────────────────────────────
  const parseWeight = (s: string) => {
    const n = parseFloat(s.replace(/[^0-9.]/g, ''));
    return n > 0 && n < 2000 ? n : null;
  };

  await ctx.reply("Now the fun part. Give me your 1RM estimates (lbs). Estimate is fine — I'll calibrate.\n\nSquat 1RM?");
  const squat = await askUntilValid(conversation, ctx, '', parseWeight, "just a number bro (lbs)");

  const bench = await askUntilValid(conversation, ctx, "Bench?", parseWeight, "just a number bro (lbs)");
  const deadlift = await askUntilValid(conversation, ctx, "Deadlift?", parseWeight, "just a number bro (lbs)");
  const ohp = await askUntilValid(conversation, ctx, "OHP?", parseWeight, "just a number bro (lbs)");

  // ── Experience ────────────────────────────────────────────────────────────
  const experience = await askUntilValid(
    conversation, ctx,
    "Experience level? *beginner* (< 1yr), *intermediate* (1–3yr), *advanced* (3yr+)",
    parseExperience,
    "type: beginner, intermediate, or advanced",
    { parse_mode: 'Markdown' } as never,
  );

  // ── Weak points ───────────────────────────────────────────────────────────
  await ctx.reply("Any weak points to prioritize? (chest, back, legs, shoulders, arms — or say none)");
  const weakCtx = await conversation.waitFor('message:text');
  const weakPoints = parseWeakPoints(weakCtx.message.text);

  // ── Build profile ─────────────────────────────────────────────────────────
  const profile: UserProfile = {
    name,
    mode: mode!,
    lifts: { squat: squat!, bench: bench!, deadlift: deadlift!, ohp: ohp! },
    trainingDaysPerWeek: trainingDaysPerWeek!,
    experience: experience!,
    weakPoints,
    createdAt: new Date().toISOString(),
  };

  await ctx.reply(`Got it ${name}. Generating your first week...\n\n🔄 _Building your program..._`, { parse_mode: 'Markdown' });

  // ── Generate week plan ────────────────────────────────────────────────────
  const emptyState: UserState = {
    telegramId,
    profile,
    currentWeek: null,
    checkIns: [],
    weekSummaries: [],
    blockWeekCounter: 1,
    onboardingComplete: false,
    lastUpdated: new Date().toISOString(),
  };

  const deloadSignals = computeDeloadSignals(emptyState);
  const weekPlan = await conversation.external(() =>
    generateWeekPlan(profile, [], deloadSignals, 1),
  );

  const state: UserState = {
    ...emptyState,
    currentWeek: weekPlan,
    onboardingComplete: true,
  };

  await conversation.external(() => saveUser(state));

  await ctx.reply(formatNewWeekAnnouncement(weekPlan), { parse_mode: 'Markdown' });
  await ctx.reply("Use /today to see your first workout. Let's GO. 🔥");
}
