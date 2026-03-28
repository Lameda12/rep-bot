import { Bot, type Context } from 'grammy';
import { conversations, createConversation, type ConversationFlavor, type ConversationData, type VersionedState } from '@grammyjs/conversations';
import { conversationStorage } from './redis';
import { onboardingConversation } from './conversations/onboarding';
import { checkinConversation } from './conversations/checkin';
import { reviewConversation } from './conversations/review';
import { handleToday } from './handlers/today';
import { handleWeek } from './handlers/week';
import { handleFreeText } from './handlers/freetext';

export type BotContext = ConversationFlavor<Context>;

function makeBotInstance() {
  const bot = new Bot<BotContext>(process.env.TELEGRAM_BOT_TOKEN!);

  // Conversations middleware with Upstash-backed storage
  bot.use(
    conversations<BotContext, BotContext>({
      storage: {
        type: 'key',
        version: 1,
        adapter: conversationStorage as {
          read(key: string): Promise<VersionedState<ConversationData> | undefined>;
          write(key: string, value: VersionedState<ConversationData>): Promise<void>;
          delete(key: string): Promise<void>;
        },
      },
    }),
  );

  // Register all multi-step conversations
  bot.use(createConversation(onboardingConversation, 'onboarding'));
  bot.use(createConversation(checkinConversation, 'checkin'));
  bot.use(createConversation(reviewConversation, 'review'));

  // ── Command handlers ──────────────────────────────────────────────────────

  bot.command('start', async (ctx) => {
    await ctx.conversation.enter('onboarding');
  });

  bot.command('checkin', async (ctx) => {
    await ctx.conversation.enter('checkin');
  });

  bot.command('review', async (ctx) => {
    await ctx.conversation.enter('review');
  });

  bot.command('today', handleToday);
  bot.command('week', handleWeek);

  // ── Free text ─────────────────────────────────────────────────────────────
  bot.on('message:text', handleFreeText);

  return bot;
}

// Singleton — reused across warm Vercel invocations
export const bot = makeBotInstance();
