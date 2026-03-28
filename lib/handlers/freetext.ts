import type { BotContext } from '../bot';
import { getUser } from '../redis';
import { checkRateLimit } from '../redis';
import { streamFreeTextReply } from '../agent';

export async function handleFreeText(ctx: BotContext) {
  const telegramId = ctx.from!.id;
  const state = await getUser(telegramId);

  if (!state?.onboardingComplete) {
    await ctx.reply("ayo run /start first — I need your stats before we can talk fr");
    return;
  }

  const withinLimit = await checkRateLimit(telegramId);
  if (!withinLimit) {
    await ctx.reply("bro chill, I need a breather — try again in a few 😮‍💨");
    return;
  }

  const userMessage = ctx.message?.text ?? '';
  if (!userMessage.trim()) return;

  const placeholder = await ctx.reply("...");
  let accumulated = '';
  let lastEdit = Date.now();

  try {
    const textStream = await streamFreeTextReply(
      userMessage,
      state.profile,
      state.checkIns.slice(-3),
    );

    for await (const chunk of textStream) {
      accumulated += chunk;
      if (Date.now() - lastEdit > 500) {
        await ctx.api.editMessageText(ctx.chat!.id, placeholder.message_id, accumulated);
        lastEdit = Date.now();
      }
    }

    await ctx.api.editMessageText(ctx.chat!.id, placeholder.message_id, accumulated);
  } catch {
    const finalText = accumulated || "my brain glitched bro — say that again";
    await ctx.api
      .editMessageText(ctx.chat!.id, placeholder.message_id, finalText)
      .catch(() => null);
  }
}
