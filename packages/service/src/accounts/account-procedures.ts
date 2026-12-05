import type { AccountAccessRow, AccountSeamEffect } from "@repo/database/models/account-store";
import { writeAccountTimeZone } from "@repo/database/models/account-time-zone";
import { stampPresence } from "@repo/database/models/presence-store";
import { CLIENT_PLATFORM, presentedClient } from "@repo/features/client-identity";
import type { PresenceDoneAnswer } from "@repo/features/presence-wire";
import type { TimeZoneDoneAnswer } from "@repo/features/time-zone-wire";
import {
  isNewAgentServersOffJson,
  newAgentServersOffFrom,
  newAgentServersOffJsonOf,
} from "@repo/settings";
import { Clock, Effect, Predicate } from "effect";
import { isAdminRole } from "../admin/admin-access.js";
import { standingSupportAccess } from "../auth/auth-policy.js";
import { switchedOffServers } from "../custom-mcp/custom-switches.js";
import {
  HOSTED_REFUSAL,
  hostedStoreOrUnavailable,
  type UserIdResolver,
} from "../http/http-effect.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
import {
  type AccountPreferenceSeams,
  readOwnPreferences,
  writeOwnPreferences,
} from "./account-preferences.js";
import { AGENT_FEEDBACK, AGENT_FEEDBACK_DOOR, sendAgentFeedback } from "./agent-feedback.js";
import { allowedCommandsProcedures } from "./allowed-commands-procedures.js";
import { memoriesProcedures } from "./memories-procedures.js";
import {
  type ProviderKeysProcedureSeams,
  providerKeysProcedures,
} from "./provider-keys-procedures.js";
import { soundsProcedures } from "./sounds-procedures.js";
import { viewChoicesProcedures } from "./view-choices-procedures.js";

export interface AccountProcedureSeams
  extends AccountPreferenceSeams,
    Pick<ProviderKeysProcedureSeams, "agentImageReference"> {
  resolveUserId: UserIdResolver;
  readAccess: (userId: string) => AccountSeamEffect<AccountAccessRow>;
}

const PRESENCE_DONE: PresenceDoneAnswer = { done: true };

const TIME_ZONE_DONE: TimeZoneDoneAnswer = { done: true };

export function accountProcedures(seams: AccountProcedureSeams) {
  const signedIn = hosted.account.use(accountMiddleware(seams.resolveUserId));

  return {
    preferences: signedIn.preferences.effect(function* ({ context }) {
      return yield* readOwnPreferences(seams, context.userId);
    }),

    access: signedIn.access.effect(function* ({ context }) {
      const access = yield* hostedStoreOrUnavailable(seams.readAccess(context.userId));
      const now = yield* Clock.currentTimeMillis;

      return {
        admin: isAdminRole(access.role),
        supportAccessUntil: standingSupportAccess(access.supportAccessUntil, now),
      };
    }),

    active: signedIn.active.effect(function* ({ context }) {
      yield* hostedStoreOrUnavailable(stampPresence(context.userId));

      return PRESENCE_DONE;
    }),

    writeTimeZone: signedIn.writeTimeZone.effect(function* ({ context, input }) {
      yield* hostedStoreOrUnavailable(writeAccountTimeZone(context.userId, input.timeZone));

      return TIME_ZONE_DONE;
    }),

    writePreferences: signedIn.writePreferences.effect(function* ({ context, input }) {
      const asked = input.newAgentServersOff;

      if (!Predicate.isString(asked) || !isNewAgentServersOffJson(asked))
        return yield* writeOwnPreferences(seams, context.userId, input);
      const row = yield* hostedStoreOrUnavailable(seams.readPreferences(context.userId));

      const servers = switchedOffServers(
        context.request,
        newAgentServersOffFrom(row?.preferences.newAgentServersOff),
        newAgentServersOffFrom(asked),
      );

      if (servers === undefined) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);

      return yield* writeOwnPreferences(seams, context.userId, {
        ...input,
        newAgentServersOff: newAgentServersOffJsonOf(servers),
      });
    }),

    sendFeedback: signedIn.sendFeedback.effect(function* ({ context, input }) {
      const cli = presentedClient(context.request.headers)?.platform === CLIENT_PLATFORM.CLI;
      const door = cli ? AGENT_FEEDBACK_DOOR.CLI : AGENT_FEEDBACK_DOOR.API;

      const answer = yield* hostedStoreOrUnavailable(
        sendAgentFeedback(context.userId, input.feedback, door),
      );

      switch (answer.kind) {
        case AGENT_FEEDBACK.NO_ACCOUNT:
          return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
        case AGENT_FEEDBACK.UNDELIVERED:
          return yield* Effect.fail(HOSTED_REFUSAL.UPSTREAM_ERROR);
        case AGENT_FEEDBACK.SENT:
          return { delivered: true as const };
      }
    }),

    ...providerKeysProcedures(seams),
    ...memoriesProcedures(seams),
    ...soundsProcedures(seams),
    ...viewChoicesProcedures(seams),
    ...allowedCommandsProcedures(seams),
  };
}
