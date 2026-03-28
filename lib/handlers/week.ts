import type { BotContext } from '../bot';
import { getUser } from '../redis';
import { rollingFatigue } from '../fatigue';
import { formatWeekOverview } from '../format';

export async function handleWeek(ctx: BotContext) {
  const telegramId = ctx.from!.id;
  const state = await getUser(telegramId);

  if (!state?.onboardingComplete) {
    await ctx.reply("run /start first bro");
    return;
  }

  if (!state.currentWeek) {
    await ctx.reply("no active week. Run /review to generate one.");
    return;
  }

  const rolling = rollingFatigue(state.checkIns);
  const overview = formatWeekOverview(state.currentWeek, Math.round(rolling * 10) / 10);

  await ctx.reply(overview, { parse_mode: 'Markdown' });
}
