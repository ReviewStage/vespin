import type { ContractedRouter } from "@orpc/server";
import type { MemberDatabase } from "@repo/database/core/scoped-db";
import type { AccountAccessRow, AccountSeamEffect } from "@repo/database/models/account-store";
import { writeAccountTimeZone } from "@repo/database/models/account-time-zone";
import { stampPresence } from "@repo/database/models/presence-store";
import { CLIENT_PLATFORM, presentedClient } from "@repo/features/client-identity";
import { type HostedContract, hostedOperations } from "@repo/features/contract";
import type { PresenceDoneAnswer } from "@repo/features/presence-wire";
import type { TimeZoneDoneAnswer } from "@repo/features/time-zone-wire";
import {
  isNewAgentServersOffJson,
  newAgentServersOffFrom,
  newAgentServersOffJsonOf,
} from "@repo/settings";
import { Clock, Effect, Predicate, Redacted } from "effect";
import { isAdminRole } from "../admin/admin-access.js";
import { idleCheckInsResumed } from "../agents/idle-check-ins.js";
import { standingSupportAccess } from "../auth/auth-policy.js";
import { HostedEnvironment } from "../environment.js";
import {
  HOSTED_REFUSAL,
  hostedStoreOrUnavailable,
  type UserIdResolver,
} from "../http/http-effect.js";
import { accountMiddleware, type HostedProcedureContext, hostedPart } from "../orpc/base.js";
import { handle } from "../orpc/handle.js";
import { readFlagsEffect } from "../providers/posthog.js";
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
    Pick<ProviderKeysProcedureSeams, "agentBase"> {
  resolveUserId: UserIdResolver;
  readAccess: (db: MemberDatabase) => AccountSeamEffect<AccountAccessRow>;
}

const PRESENCE_DONE: PresenceDoneAnswer = { done: true };

const TIME_ZONE_DONE: TimeZoneDoneAnswer = { done: true };

export function accountProcedures(
  seams: AccountProcedureSeams,
): ContractedRouter<HostedContract["account"], HostedProcedureContext> {
  const signedIn = hostedPart.use(accountMiddleware(seams.resolveUserId));

  const own = signedIn.router({
    preferences: handle(hostedOperations["account.preferences"], function* ({ input, db }) {
      return yield* readOwnPreferences(seams, db, input?.workspaceId);
    }),

    access: handle(hostedOperations["account.access"], function* ({ db }) {
      const access = yield* hostedStoreOrUnavailable(seams.readAccess(db));
      const now = yield* Clock.currentTimeMillis;

      return {
        admin: isAdminRole(access.role),
        supportAccessUntil: standingSupportAccess(access.supportAccessUntil, now),
      };
    }),

    rollouts: handle(hostedOperations["account.rollouts"], function* ({ userId, request }) {
      const environment = yield* HostedEnvironment;
      const key = environment.posthogProjectApiKey;

      if (key === undefined) return {};
      const client = presentedClient(request.headers);

      const rollouts = yield* readFlagsEffect(
        {
          api_key: Redacted.value(key),
          distinct_id: userId,
          person_properties:
            client === undefined ? {} : { platform: client.platform, app_version: client.version },
        },
        environment.posthogIngestHost,
      );

      return rollouts === undefined ? {} : { rollouts };
    }),

    active: handle(hostedOperations["account.active"], function* ({ userId }) {
      yield* hostedStoreOrUnavailable(stampPresence(userId));
      yield* idleCheckInsResumed(userId);

      return PRESENCE_DONE;
    }),

    writeTimeZone: handle(hostedOperations["account.writeTimeZone"], function* ({ input, db }) {
      yield* hostedStoreOrUnavailable(writeAccountTimeZone(db, input.timeZone));

      return TIME_ZONE_DONE;
    }),

    writePreferences: handle(
      hostedOperations["account.writePreferences"],
      function* ({ input, db }) {
        const asked = input.newAgentServersOff;

        if (!Predicate.isString(asked) || !isNewAgentServersOffJson(asked))
          return yield* writeOwnPreferences(seams, db, input);

        return yield* writeOwnPreferences(seams, db, {
          ...input,
          newAgentServersOff: newAgentServersOffJsonOf(newAgentServersOffFrom(asked)),
        });
      },
    ),

    sendFeedback: handle(
      hostedOperations["account.sendFeedback"],
      function* ({ input, userId, request }) {
        const cli = presentedClient(request.headers)?.platform === CLIENT_PLATFORM.CLI;
        const door = cli ? AGENT_FEEDBACK_DOOR.CLI : AGENT_FEEDBACK_DOOR.API;

        const answer = yield* hostedStoreOrUnavailable(
          sendAgentFeedback(userId, input.feedback, door),
        );

        switch (answer.kind) {
          case AGENT_FEEDBACK.NO_ACCOUNT:
            return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
          case AGENT_FEEDBACK.UNDELIVERED:
            return yield* Effect.fail(HOSTED_REFUSAL.UPSTREAM_ERROR);
          case AGENT_FEEDBACK.SENT:
            return { delivered: true as const };
        }
      },
    ),
  });

  return {
    ...own,
    ...providerKeysProcedures(seams),
    ...memoriesProcedures(seams),
    ...soundsProcedures(seams),
    ...viewChoicesProcedures(seams),
    ...allowedCommandsProcedures(seams),
  };
}
