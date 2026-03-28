import { Redis } from '@upstash/redis';
import type { UserState } from './types';

export const redis = new Redis({
  url: process.env.UPSTASH_REDIS_REST_URL!,
  token: process.env.UPSTASH_REDIS_REST_TOKEN!,
});

const userKey = (id: number) => `user:${id}`;
const rateLimitKey = (id: number) => `ratelimit:${id}`;

export async function getUser(telegramId: number): Promise<UserState | null> {
  try {
    return await redis.get<UserState>(userKey(telegramId));
  } catch {
    return null;
  }
}

export async function saveUser(state: UserState): Promise<void> {
  state.lastUpdated = new Date().toISOString();
  await redis.set(userKey(state.telegramId), state);
}

export async function checkRateLimit(telegramId: number): Promise<boolean> {
  const key = rateLimitKey(telegramId);
  const count = await redis.incr(key);
  if (count === 1) await redis.expire(key, 600);
  return count <= 10;
}

// Custom grammy conversation storage adapter backed by Upstash Redis
// Implements the StorageAdapter interface grammy expects
export const conversationStorage = {
  async read(key: string): Promise<unknown> {
    const val = await redis.get(key);
    return val ?? undefined;
  },
  async write(key: string, value: unknown): Promise<void> {
    await redis.set(key, value, { ex: 3600 }); // 1hr TTL — stale conversations auto-expire
  },
  async delete(key: string): Promise<void> {
    await redis.del(key);
  },
};
