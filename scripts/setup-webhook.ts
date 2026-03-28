/**
 * Run once after deploying to register the Telegram webhook.
 * Usage: npm run setup-webhook
 * Requires TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET, and VERCEL_URL in .env.local
 */
import { config } from 'dotenv';
import { resolve } from 'path';

config({ path: resolve(process.cwd(), '.env.local') });

const TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const SECRET = process.env.TELEGRAM_WEBHOOK_SECRET;
const VERCEL_URL = process.env.VERCEL_URL ?? process.env.NEXT_PUBLIC_VERCEL_URL;

if (!TOKEN || !SECRET || !VERCEL_URL) {
  console.error('Missing env vars: TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET, VERCEL_URL');
  process.exit(1);
}

const webhookUrl = `https://${VERCEL_URL}/api/telegram`;

const res = await fetch(
  `https://api.telegram.org/bot${TOKEN}/setWebhook?url=${webhookUrl}&secret_token=${SECRET}`,
);

const data = await res.json();
console.log('setWebhook response:', JSON.stringify(data, null, 2));

if (data.ok) {
  console.log(`✅ Webhook registered: ${webhookUrl}`);
} else {
  console.error('❌ Failed to register webhook:', data.description);
  process.exit(1);
}
