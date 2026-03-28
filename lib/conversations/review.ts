import type { Conversation } from '@grammyjs/conversations';
import type { BotContext } from '../bot';
import { getUser, saveUser } from '../redis';
import { generateWeekPlan, generateWeeklyReview } from '../agent';
import { computeDeloadSignals, computeWeekAvgFatigue } from '../fatigue';
import { formatNewWeekAnnouncement } from '../format';
import type { WeekSummary } from '../types';

type MyConversation = Conversation<BotContext, BotContext>;

export async function reviewConversation(
  conversation: MyConversation,
  ctx: BotContext,
) {
  const telegramId = ctx.from!.id;
  const state = await conversation.external(() => getUser(telegramId));

  if (!state?.onboardingComplete) {
    await ctx.reply("bro run /start first");
    return;
  }

  if (!state.currentWeek) {
    await ctx.reply("no current week found. Starting fresh — generating week 1...");
    const deloadSignals = computeDeloadSignals(state);
    const plan = await conversation.external(() =>
      generateWeekPlan(state.profile, state.weekSummaries, deloadSignals, 1),
    );
    await conversation.external(() =>
      saveUser({ ...state, currentWeek: plan, blockWeekCounter: 1 }),
    );
    await ctx.reply(formatNewWeekAnnouncement(plan), { parse_mode: 'Markdown' });
    return;
  }

  // ── Early review guard ────────────────────────────────────────────────────
  const startDate = new Date(state.currentWeek.startDate);
  const now = new Date();
  const daysElapsed = Math.floor((now.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24));
  const uncompletedTrainingDays = state.currentWeek.days.filter(
    (d) => d.type === 'training' && !d.completed,
  ).length;

  if (daysElapsed < 6 && uncompletedTrainingDays > 0) {
    await ctx.reply(
      `bro we still got ${uncompletedTrainingDays} training day${uncompletedTrainingDays > 1 ? 's' : ''} left fr fr 😤\n\nWant to review early anyway? (yes/no)`,
    );
    const overrideCtx = await conversation.waitFor('message:text');
    if (!['yes', 'y', 'yeah'].includes(overrideCtx.message.text.trim().toLowerCase())) {
      await ctx.reply("good. Go finish the week. 💪");
      return;
    }
    await ctx.reply("ngl you left some days on the table but we move fr");
  }

  await ctx.reply("_Reviewing your week..._", { parse_mode: 'Markdown' });

  // ── Generate review ───────────────────────────────────────────────────────
  const deloadSignals = computeDeloadSignals(state);
  const weekCheckIns = state.checkIns.filter(
    (c) => {
      const checkInDate = new Date(c.date);
      const weekEnd = new Date(state.currentWeek!.startDate);
      weekEnd.setDate(weekEnd.getDate() + 7);
      return checkInDate >= startDate && checkInDate < weekEnd;
    },
  );

  const { summaryText, weekSummary: partialSummary, deloadNextWeek } =
    await conversation.external(() =>
      generateWeeklyReview(
        state.currentWeek!,
        weekCheckIns,
        state.weekSummaries,
        deloadSignals,
      ),
    );

  // Build and store week summary — caller sets deloadTriggered from AI result
  const daysCompleted = state.currentWeek.days.filter(
    (d) => d.type === 'training' && d.completed,
  ).length;
  const daysPlanned = state.currentWeek.days.filter((d) => d.type === 'training').length;

  const completeSummary: WeekSummary = {
    weekId: state.currentWeek.weekId,
    startDate: state.currentWeek.startDate,
    blockWeek: state.currentWeek.blockWeek,
    avgFatigueScore: computeWeekAvgFatigue(weekCheckIns),
    daysCompleted,
    daysPlanned,
    deloadTriggered: deloadNextWeek, // caller sets this, not AI
    aiSummary: (partialSummary as { aiSummary?: string }).aiSummary ?? '',
  };

  await ctx.reply(summaryText);

  // ── Generate next week ────────────────────────────────────────────────────
  await ctx.reply("_Building next week..._", { parse_mode: 'Markdown' });

  const updatedSummaries = [...state.weekSummaries, completeSummary];

  // blockWeekCounter logic (per spec):
  // - deload: call generateWeekPlan, then set blockWeekCounter = 1
  // - no deload: increment blockWeekCounter, then call generateWeekPlan
  const nextBlockWeek = deloadNextWeek ? 1 : state.blockWeekCounter + 1;
  const newDeloadSignals = { ...deloadSignals, blockWeekCounter: nextBlockWeek };

  const nextWeekPlan = await conversation.external(() =>
    generateWeekPlan(
      state.profile,
      updatedSummaries,
      newDeloadSignals,
      nextBlockWeek,
    ),
  );

  await conversation.external(() =>
    saveUser({
      ...state,
      currentWeek: nextWeekPlan,
      weekSummaries: updatedSummaries,
      blockWeekCounter: nextBlockWeek,
    }),
  );

  if (deloadNextWeek) {
    await ctx.reply("⚠️ *DELOAD WEEK* — you earned it bro. Volume cut, stay moving, come back fresh.", { parse_mode: 'Markdown' });
  }

  await ctx.reply(formatNewWeekAnnouncement(nextWeekPlan), { parse_mode: 'Markdown' });
}
