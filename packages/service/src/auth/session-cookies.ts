import { Context } from "effect";

const COOKIE_ANSWER = {
  SET_COOKIE: "set-cookie",
  CACHE_CONTROL: "cache-control",
  PRIVATE: "private, no-store",
} as const;

export const SESSION_COOKIE_FRESH_MS = 5_000;

export class SessionCookies extends Context.Service<SessionCookies, { readonly kept: string[] }>()(
  "SessionCookies",
) {}

export function withoutSessionCookies<Services>(
  services: Context.Context<Services>,
): Context.Context<Exclude<Services, SessionCookies>> {
  return Context.omit(SessionCookies)(services);
}

export function droppedLateSessionCookies(kept: string[], elapsedMs: number): number {
  if (elapsedMs <= SESSION_COOKIE_FRESH_MS) return 0;

  return kept.splice(0).length;
}

export function answeredWithSessionCookies(response: Response, kept: readonly string[]): Response {
  if (kept.length === 0) return response;

  for (const cookie of kept) response.headers.append(COOKIE_ANSWER.SET_COOKIE, cookie);
  response.headers.set(COOKIE_ANSWER.CACHE_CONTROL, COOKIE_ANSWER.PRIVATE);

  return response;
}
