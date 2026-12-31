import { memberDb } from "@repo/database/core/scoped-db";
import { settleRunnerLostTurns } from "@repo/database/models/abandoned-turns";
import {
  deletePersonalAgents,
  releaseSandboxesOf,
  unsettledConversationsOf,
} from "@repo/database/models/account-leaving";
import { attachmentBlobPurgeNudged } from "@repo/database/models/attachment-blob-tombstones";
import { accountScheduledAutomations } from "@repo/database/models/automation-store";
import {
  commentThreadIdsWhere,
  forgetDeletedCommentThreads,
  threadsInInboxOf,
} from "@repo/database/models/comment-thread-delete";
import { forgetGitHubApprovalRequester } from "@repo/database/models/github-approval-request-store";
import { forgetHeldPushes } from "@repo/database/models/held-push-store";
import {
  deleteReadStateOfGoneInboxItems,
  inboxItemIdsWhere,
} from "@repo/database/models/inbox-item-delete";
import { forgetPhones, type OwnedPhone } from "@repo/database/models/live-activity-state";
import { forgetMacAppIcons } from "@repo/database/models/mac-app-icon-store";
import { forgetPresence } from "@repo/database/models/presence-store";
import { listPushDevices } from "@repo/database/models/push-device-store";
import { standingSessionsOf } from "@repo/database/models/recorded-session";
import { storeWriter } from "@repo/database/models/writer";
import { inboxItem } from "@repo/database/schemas/inbox";
import { eq } from "drizzle-orm";
import { Clock, Effect, Redacted } from "effect";
import type { HttpClient } from "effect/http";
import { CODER_TOOL_SET } from "../agents/coder-host/tool-set.js";
import { accountHostVmsDeleted } from "../agents/device-discard.js";
import { managersHandedOn } from "../agents/manager-members.js";
import { retireSessions, retiringReach } from "../agents/retire-sessions.js";
import { type SignInGrant, SignInRevocation } from "../auth/sign-in-revocation.js";
import { leaverAutomationsPaused, schedulesForgotten } from "../automations/automation-cadence.js";
import { TURN_FAILURE } from "../core.js";
import { HostedEnvironment } from "../environment.js";
import { revokeIntegrationGrants } from "../integrations/integration-connect.js";
import {
  type IntegrationConnectionRow,
  readEveryWorkspaceIntegrationConnection,
} from "../integrations/integration-store.js";
import { forgetPosthogPersonEffect } from "../providers/posthog.js";
import { readAccountPerson } from "./account-person.js";
import { onboardingForgotten } from "./onboarding-events.js";
import { leaverManagersArchived } from "./workspace-member-operations.js";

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

const ACCOUNT_DELETED_DETAIL = "the account the turn ran for was deleted";

const accountTurnsSettled = /* @__PURE__ */ Effect.fn("web/accountTurnsSettled")(function* (
  userId: string,
) {
  const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
  const now = yield* Clock.currentTimeMillis;
  yield* Effect.forEach(
    yield* unsettledConversationsOf(yield* memberDb(userId)),
    (conversationId) =>
      settleRunnerLostTurns(
        writer,
        conversationId,
        now,
        TURN_FAILURE.SESSION_ENDED,
        ACCOUNT_DELETED_DETAIL,
      ),
    { discard: true },
  );
});

export interface AccountDeletionPending {
  readonly grants: readonly IntegrationConnectionRow[];
  readonly signIns: readonly SignInGrant[];
  readonly schedules: readonly { readonly id: string; readonly organizationId: string }[];
  readonly inboxItemIds: readonly string[];
  readonly email: string | undefined;
  readonly commentThreadIds: readonly string[];
  readonly phones: readonly OwnedPhone[];
}

export const beforeAccountDeletion = /* @__PURE__ */ Effect.fn("web/beforeAccountDeletion")(
  function* (userId: string) {
    const retiring = yield* retiringReach(userId);
    yield* retireSessions(retiring, yield* standingSessionsOf(userId));
    yield* accountTurnsSettled(userId);
    yield* accountHostVmsDeleted(userId);
    yield* forgetAnalytics(userId);
    const grants = yield* readEveryWorkspaceIntegrationConnection(userId);
    const signIns = yield* (yield* SignInRevocation).grantsOf(userId);
    const schedules = yield* accountScheduledAutomations(userId);
    const inboxItemIds = yield* inboxItemIdsWhere(eq(inboxItem.userId, userId));
    const email = (yield* readAccountPerson(userId))?.email;

    const commentThreadIds = yield* commentThreadIdsWhere(threadsInInboxOf({ userId }));
    const phones = (yield* listPushDevices(userId)).map(({ id }) => ({ userId, pushDeviceId: id }));

    return {
      grants,
      signIns,
      schedules,
      inboxItemIds,
      email,
      commentThreadIds,
      phones,
    } satisfies AccountDeletionPending;
  },
);

export const sharedWorkspaceLeft = /* @__PURE__ */ Effect.fn("web/sharedWorkspaceLeft")(function* (
  userId: string,
  organizationId: string,
) {
  yield* leaverManagersArchived(organizationId, userId);
  yield* managersHandedOn(userId, organizationId);
  yield* leaverAutomationsPaused(organizationId, userId);
});

export const accountAgentsLeft = /* @__PURE__ */ Effect.fn("web/accountAgentsLeft")(function* (
  userId: string,
) {
  const db = yield* memberDb(userId);
  yield* deletePersonalAgents(db);
  yield* releaseSandboxesOf(db);
  yield* forgetGitHubApprovalRequester(db);
});

export const afterAccountDeletion = /* @__PURE__ */ Effect.fn("web/afterAccountDeletion")(
  function* (userId: string, pending: AccountDeletionPending) {
    const signIns = yield* SignInRevocation;
    yield* deleteReadStateOfGoneInboxItems(pending.inboxItemIds).pipe(
      Effect.catch((failure) =>
        Effect.logError("The account's deletion left its Inbox items' read marks", failure),
      ),
    );
    yield* forgetMacAppIcons(yield* memberDb(userId)).pipe(
      Effect.catch((failure) =>
        Effect.logError("The account's deletion left its Mac app icons standing", failure),
      ),
    );
    yield* attachmentBlobPurgeNudged;
    yield* forgetDeletedCommentThreads(pending.commentThreadIds).pipe(
      Effect.catch((failure) =>
        Effect.logError("The account's deletion left its comments' read marks standing", failure),
      ),
    );
    yield* forgetPhones(pending.phones);
    yield* Effect.all(
      [revokeIntegrationGrants(userId, pending.grants), signIns.revoke(pending.signIns)],
      { concurrency: "unbounded", discard: true },
    );
    yield* schedulesForgotten(pending.schedules);

    if (pending.email !== undefined) yield* onboardingForgotten(pending.email);
    yield* forgetHeldPushes(yield* memberDb(userId)).pipe(
      Effect.catch((failure) =>
        Effect.logWarning(`a deleted account's held pushes were left to expire: ${failure._tag}`),
      ),
    );
    yield* forgetPresence(yield* memberDb(userId));
  },
);
