import { request } from '@playwright/test';

export const BYPASS_STATE = 'test-results/.vercel-bypass.json';

// A protected Vercel preview needs its automation-bypass secret. Trade it once
// for Vercel's bypass cookie so the secret is never sent to third parties
// (such as the web font host) the way a global header would be.
export default async function globalSetup() {
  const secret = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
  const base = process.env.BASE_URL;
  if (!secret || !base) return;
  const ctx = await request.newContext();
  const url = new URL('/', base);
  url.searchParams.set('x-vercel-protection-bypass', secret);
  url.searchParams.set('x-vercel-set-bypass-cookie', 'true');
  const res = await ctx.get(url.toString());
  if (!res.ok()) throw new Error(`Vercel bypass failed: ${res.status()}`);
  await ctx.storageState({ path: BYPASS_STATE });
  await ctx.dispose();
}
