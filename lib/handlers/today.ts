import type { BotContext } from '../bot';
import { getUser } from '../redis';
import { streamTodayHype } from '../agent';
import { formatTodayWorkout } from '../format';

export async function handleToday(ctx: BotContext) {
  const telegramId = ctx.from!.id;
  const state = await getUser(telegramId);

  if (!state?.onboardingComplete) {
    await ctx.reply("bro run /start first — I need your profile");
    return;
  }

  if (!state.currentWeek) {
    await ctx.reply("no active week. Run /review to generate one.");
    return;
  }

  const todayISO = new Date().toISOString().split('T')[0];
  const todayDay = state.currentWeek.days.find((d) => d.date === todayISO);

  if (!todayDay) {
    const weekEnd = new Date(state.currentWeek.startDate);
    weekEnd.setDate(weekEnd.getDate() + 6);
    const weekEndISO = weekEnd.toISOString().split('T')[0];

    if (todayISO > weekEndISO) {
      await ctx.reply("week's done bro 🏁 — run /review to get next week");
    } else {
      // Before week start — show day 1
      const day1 = state.currentWeek.days[0];
      await ctx.reply(formatTodayWorkout(day1), { parse_mode: 'Markdown' });
    }
    return;
  }

  // Send the workout block
  await ctx.reply(formatTodayWorkout(todayDay), { parse_mode: 'Markdown' });

  // Only stream hype for training days
  if (todayDay.type !== 'training') return;

  // Send placeholder, then stream hype into it
  const placeholder = await ctx.reply("🔥 ...");
  let accumulated = '';
  let lastEdit = Date.now();

  try {
    const textStream = await streamTodayHype(todayDay, state.profile);

    for await (const chunk of textStream) {
      accumulated += chunk;
      if (Date.now() - lastEdit > 500) {
        await ctx.api.editMessageText(ctx.chat!.id, placeholder.message_id, `🔥 ${accumulated}`);
        lastEdit = Date.now();
      }
    }

    // Final edit
    await ctx.api.editMessageText(ctx.chat!.id, placeholder.message_id, `🔥 ${accumulated}`);
  } catch {
    // AbortSignal timeout or network issue — finalize with what we have
    const finalText = accumulated || "LETS GET IT BRO. No more waiting. GO.";
    await ctx.api
      .editMessageText(ctx.chat!.id, placeholder.message_id, `🔥 ${finalText}`)
      .catch(() => null);
  }
}
