import type { Conversation } from '@grammyjs/conversations';
import type { BotContext } from '../bot';
import { getUser, saveUser } from '../redis';
import { adaptRemainingDays } from '../agent';
import { dailyFatigueScore, parseSorenessCount } from '../fatigue';
import type { CheckIn } from '../types';

type MyConversation = Conversation<BotContext, BotContext>;

export async function checkinConversation(
  conversation: MyConversation,
  ctx: BotContext,
) {
  const telegramId = ctx.from!.id;
  const state = await conversation.external(() => getUser(telegramId));

  if (!state?.onboardingComplete) {
    await ctx.reply("bro run /start first fr fr — I need your stats before I can track anything");
    return;
  }

  if (!state.currentWeek) {
    await ctx.reply("no active week bro — run /review to generate one");
    return;
  }

  const todayISO = new Date().toISOString().split('T')[0];

  // Find today's day in the current week
  const todayDay = state.currentWeek.days.find((d) => d.date === todayISO);
  if (!todayDay) {
    await ctx.reply("today's not in your current week bro. Run /review to build next week.");
    return;
  }

  // Same-day override guard
  const existingCheckIn = state.checkIns.find((c) => c.date === todayISO);
  if (existingCheckIn) {
    await ctx.reply(
      `bro you already checked in today — override it? (y/n)\n\n_Previous: cooked=${existingCheckIn.cooked}/10, sleep=${existingCheckIn.sleep}h_`,
      { parse_mode: 'Markdown' },
    );
    const overrideCtx = await conversation.waitFor('message:text');
    if (!['y', 'yes', 'yeah', 'yep'].includes(overrideCtx.message.text.trim().toLowerCase())) {
      await ctx.reply("aight keeping the old one. Use /today to see your workout.");
      return;
    }
    // Will replace old entry below
  }

  // ── 1. Cooked level ───────────────────────────────────────────────────────
  await ctx.reply("How cooked are you rn?\n\n1 = fresh king 👑\n10 = send help 🚑");
  let cooked = 0;
  for (let i = 0; i < 3; i++) {
    const r = await conversation.waitFor('message:text');
    const n = parseInt(r.message.text.trim());
    if (n >= 1 && n <= 10) { cooked = n; break; }
    await ctx.reply("just a number 1-10 bro");
  }
  if (cooked === 0) cooked = 5; // fallback

  // ── 2. Sleep ──────────────────────────────────────────────────────────────
  await ctx.reply("Hours of sleep last night? (just the number)");
  let sleep = 7;
  for (let i = 0; i < 3; i++) {
    const r = await conversation.waitFor('message:text');
    const n = parseFloat(r.message.text.trim());
    if (n > 0 && n <= 24) { sleep = n; break; }
    await ctx.reply("just the hours bro, like 7 or 6.5");
  }

  // ── 3. Soreness ───────────────────────────────────────────────────────────
  await ctx.reply("Anything sore? Name the spots or say none");
  const sorenessCtx = await conversation.waitFor('message:text');
  const sorenessRaw = sorenessCtx.message.text.trim();

  // ── 4. Hit yesterday ──────────────────────────────────────────────────────
  await ctx.reply("Did you crush yesterday's workout? y / n");
  const hitCtx = await conversation.waitFor('message:text');
  const completedYesterday = ['y', 'yes', 'yeah', 'yep', 'yup', 'w'].includes(
    hitCtx.message.text.trim().toLowerCase(),
  );

  // ── 5. Freetext (optional) ────────────────────────────────────────────────
  await ctx.reply("Anything else for me to know? (skip to move on)");
  const freetextCtx = await conversation.waitFor('message:text');
  const freetext = freetextCtx.message.text.trim().toLowerCase() === 'skip'
    ? ''
    : freetextCtx.message.text.trim();

  // ── Build check-in ────────────────────────────────────────────────────────
  const sorenessCount = parseSorenessCount(sorenessRaw);
  const partialCheckIn: Omit<CheckIn, 'repResponse' | 'fatigueScore'> = {
    date: todayISO,
    dayNumber: todayDay.dayNumber,
    cooked,
    sleep,
    sorenessRaw,
    sorenessCount,
    completedYesterday,
    freetext,
  };

  const fatigueScore = dailyFatigueScore({ ...partialCheckIn, repResponse: '', fatigueScore: 0 });

  // ── Get remaining training days to adapt ──────────────────────────────────
  const remainingDays = state.currentWeek.days.filter(
    (d) => d.dayNumber > todayDay.dayNumber && !d.completed && d.type === 'training',
  );

  // If overriding — restore original days before re-adaptation
  if (existingCheckIn) {
    state.currentWeek.days = state.currentWeek.days.map((d) => {
      const original = state.currentWeek!.originalDays.find((o) => o.dayNumber === d.dayNumber);
      return d.adapted && !d.completed && original ? { ...original } : d;
    });
  }

  // ── AI adaptation ─────────────────────────────────────────────────────────
  await ctx.reply("_Adapting your week..._", { parse_mode: 'Markdown' });

  const checkInForAI: CheckIn = { ...partialCheckIn, repResponse: '', fatigueScore };
  const recentCheckIns = state.checkIns.slice(-5);

  const { adaptedDays, reactionMessage } = await conversation.external(() =>
    adaptRemainingDays(checkInForAI, remainingDays, recentCheckIns),
  );

  // ── Merge adapted days back into week ─────────────────────────────────────
  for (const adapted of adaptedDays) {
    const idx = state.currentWeek.days.findIndex((d) => d.dayNumber === adapted.dayNumber);
    if (idx !== -1) state.currentWeek.days[idx] = adapted;
  }

  // Mark today as completed
  const todayIdx = state.currentWeek.days.findIndex((d) => d.dayNumber === todayDay.dayNumber);
  if (todayIdx !== -1) state.currentWeek.days[todayIdx].completed = true;

  // ── Save state ────────────────────────────────────────────────────────────
  const checkIn: CheckIn = { ...partialCheckIn, repResponse: reactionMessage, fatigueScore };

  // Replace existing same-day check-in or append
  const updatedCheckIns = state.checkIns
    .filter((c) => c.date !== todayISO)
    .concat(checkIn)
    .slice(-20); // keep last 20

  await conversation.external(() =>
    saveUser({ ...state, checkIns: updatedCheckIns }),
  );

  await ctx.reply(reactionMessage);
  await ctx.reply("Use /week to see your updated plan or /today for today's workout.");
}
