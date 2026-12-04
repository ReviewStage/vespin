import { Effect, Option } from "effect";
import type { SessionUserIdResolver } from "../http/http-effect.js";

export const sessionOfBearer: SessionUserIdResolver = (request) =>
  Effect.succeed(
    Option.fromNullishOr(request.headers.get("authorization")?.replace("Bearer ", "")),
  );

export function signedInHeaders(userId: string | undefined): Record<string, string> {
  return userId === undefined ? {} : { authorization: `Bearer ${userId}` };
}
