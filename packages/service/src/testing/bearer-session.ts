/**
 * bearer-session.ts -- a synthetic browser session for a suite: the account a request's bearer names, with no auth service behind it.
 */

import { Effect, Option } from "effect";
import type { SessionUserIdResolver } from "../http/http-effect.js";

/** The account a request's `authorization: Bearer <id>` names, as a session read answers it. */
export const sessionOfBearer: SessionUserIdResolver = (request) =>
  Effect.succeed(
    Option.fromNullishOr(request.headers.get("authorization")?.replace("Bearer ", "")),
  );

/** The headers that sign a request in as the account, or none. */
export function signedInHeaders(userId: string | undefined): Record<string, string> {
  return userId === undefined ? {} : { authorization: `Bearer ${userId}` };
}
