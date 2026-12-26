import type { SupportAccessAnswerWire } from "@repo/features/account-wire";
import { hostedOperations } from "@repo/features/contract";
import { Effect } from "effect";
import { sessionCredential } from "../auth/session-credential.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  type SessionUserIdResolver,
} from "../http/http-effect.js";
import { hosted, sessionMiddleware } from "../orpc/base.js";
import { handle } from "../orpc/handle.js";
import type { SupportAccessCalls } from "./support-access-calls.js";
import { pluginCallOrRefused } from "./workspace-access.js";

export interface SupportAccessProcedureSeams {
  resolveSessionUserId: SessionUserIdResolver;
  supportAccess: SupportAccessCalls;
}

function answered(
  write: SupportAccessCalls["grant"],
  request: Request,
): Effect.Effect<SupportAccessAnswerWire, HostedRefusal> {
  const sessionHeaders = sessionCredential(request.headers);

  if (sessionHeaders === undefined) return Effect.fail(HOSTED_REFUSAL.INVALID_TOKEN);

  return Effect.map(pluginCallOrRefused(write(sessionHeaders)), (supportAccessUntil) => ({
    supportAccessUntil,
  }));
}

export function supportAccessProcedures(seams: SupportAccessProcedureSeams) {
  const inSession = hosted.supportAccess.use(sessionMiddleware(seams.resolveSessionUserId));

  return inSession.router({
    grant: handle(hostedOperations["supportAccess.grant"], function* ({ request }) {
      return yield* answered(seams.supportAccess.grant, request);
    }),
    revoke: handle(hostedOperations["supportAccess.revoke"], function* ({ request }) {
      return yield* answered(seams.supportAccess.revoke, request);
    }),
  });
}
