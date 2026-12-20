import { attachmentBlobPurgeNudged } from "@repo/database/models/attachment-blob-tombstones";
import { accountScheduledAutomations } from "@repo/database/models/automation-store";
import { standingSessionsOf } from "@repo/database/models/recorded-session";
import { deleteAccountChiefOfStaffPages } from "@repo/database/models/task-pages";
import { Effect, Redacted } from "effect";
import type { HttpClient } from "effect/http";
import { accountHostVmsDeleted } from "../agents/device-discard.js";
import { retireSessions, retiringReach } from "../agents/retire-sessions.js";
import { type SignInGrant, SignInRevocation } from "../auth/sign-in-revocation.js";
import { schedulesForgotten } from "../automations/automation-cadence.js";
import { HostedEnvironment } from "../environment.js";
import { revokeIntegrationGrants } from "../integrations/integration-connect.js";
import {
  type IntegrationConnectionRow,
  readIntegrationConnections,
} from "../integrations/integration-store.js";
import { forgetPosthogPersonEffect } from "../providers/posthog.js";
import { readAccountPerson } from "./account-person.js";
import { onboardingForgotten } from "./onboarding-events.js";

const forgetAnalytics = /* @__PURE__ */ Effect.fn("web/forgetAnalytics")(function* (
  userId: string,
): Effect.fn.Return<void, never, HostedEnvironment | HttpClient.HttpClient> {
  const environment = yield* HostedEnvironment;

  if (!environment.posthogPersonalApiKey || !environment.posthogProjectId) return;
  const personalApiKey = Redacted.value(environment.posthogPersonalApiKey);
  const projectId = environment.posthogProjectId;
  const host = environment.posthogApiHost;
  yield* forgetPosthogPersonEffect(userId, {
    personalApiKey,
    projectId,
    ...(host ? { host } : undefined),
  }).pipe(
    Effect.catch((error) =>
      Effect.sync(() =>
        process.stderr.write(`Analytics erasure did not complete: ${error.message}\n`),
      ),
    ),
  );
});

export interface AccountDeletionPending {
  readonly grants: readonly IntegrationConnectionRow[];
  readonly signIns: readonly SignInGrant[];
  readonly schedules: readonly { readonly id: string; readonly organizationId: string }[];
  readonly email: string | undefined;
}

export const beforeAccountDeletion = /* @__PURE__ */ Effect.fn("web/beforeAccountDeletion")(
  function* (userId: string) {
    const retiring = yield* retiringReach(userId);
    yield* retireSessions(retiring, yield* standingSessionsOf(userId));
    yield* accountHostVmsDeleted(userId);
    yield* forgetAnalytics(userId);
    const grants = yield* readIntegrationConnections(userId);
    const signIns = yield* (yield* SignInRevocation).grantsOf(userId);
    const schedules = yield* accountScheduledAutomations(userId);
    const email = (yield* readAccountPerson(userId))?.email;
    yield* deleteAccountChiefOfStaffPages(userId);

    return { grants, signIns, schedules, email } satisfies AccountDeletionPending;
  },
);

export const afterAccountDeletion = /* @__PURE__ */ Effect.fn("web/afterAccountDeletion")(
  function* (userId: string, pending: AccountDeletionPending) {
    const signIns = yield* SignInRevocation;
    yield* attachmentBlobPurgeNudged;
    yield* Effect.all(
      [revokeIntegrationGrants(userId, pending.grants), signIns.revoke(pending.signIns)],
      { concurrency: "unbounded", discard: true },
    );
    yield* schedulesForgotten(pending.schedules);

    if (pending.email !== undefined) yield* onboardingForgotten(pending.email);
  },
);
