import { bot } from '@/lib/bot';

export const runtime = 'nodejs';
export const maxDuration = 60;

export async function POST(req: Request) {
  const secret = req.headers.get('x-telegram-bot-api-secret-token');
  if (!secret || secret !== process.env.TELEGRAM_WEBHOOK_SECRET) {
    return new Response('Unauthorized', { status: 401 });
  }

  try {
    const update = await req.json();
    await bot.handleUpdate(update);
  } catch (err) {
    // Log but return 200 — Telegram retries on non-200 which causes duplicate messages
    console.error('[telegram webhook error]', err);
  }

  return new Response('OK', { status: 200 });
}
