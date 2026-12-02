/**
 * chief-of-staff.ts -- every member's Chief of Staff made: as they sign up, join a workspace, or make one, and by the sweep for whoever has none.
 *
 * A member's Chief of Staff is made blank in the store
 * (`@repo/database/models/chief-of-staff`), on the member's own default
 * model where it is one of Anthropic's or OpenAI's, and on the app's
 * default otherwise. Note that it is not made through a Start
 * (`startManager`), because a Start refuses a member no credential pays
 * for yet, as one who just signed up, and a blank Manager runs nothing:
 * its payer is chosen at its first turn, as every launch chooses one, so
 * making it costs nothing until its member writes to it.
 *
 * A make that hangs off another flow (a sign-up, an accepted invitation, a
 * new workspace, the account's own read of its workspaces) never fails that flow: a failure is logged by its kind
 * alone, and the sweep (`chiefsOfStaffBackfilled`) makes it within a
 * minute, as it made one for every member who stood before there were any.
 */

import type { DatabaseServices } from "@repo/database/core/query";
import { readAccountPreferences } from "@repo/database/models/account-store";
import {
  type ChiefOfStaffChoice,
  ensureChiefOfStaff,
  membersWithoutChiefOfStaff,
  type WorkspaceMembership,
  workspacesWithoutChiefOfStaff,
} from "@repo/database/models/chief-of-staff";
import { harnessOfProvider } from "@repo/features/harness-spec";
import { AGENT_DEFAULT_CHOICE, MODEL_PROVIDER, type ModelChoice } from "@repo/features/models-wire";
import { catchAllButInterrupt, causeKind } from "@repo/runtime/effect";
import { Effect } from "effect";
import { CHIEF_OF_STAFF_BACKFILL } from "../maintenance/maintenance-bounds.js";
import { providerModelOf } from "../providers/model-catalog.js";

/** The providers whose models a Chief of Staff is made on as its member's default: those every workspace runs. */
const MADE_ON_PROVIDERS: ReadonlySet<string> = new Set([
  MODEL_PROVIDER.ANTHROPIC,
  MODEL_PROVIDER.OPENAI,
]);

/** The choice a member's Chief of Staff is made on: their stored default where every workspace runs its provider, else the app's default; with its runtime. */
function madeOn(stored: ModelChoice | undefined): ChiefOfStaffChoice {
  const provider = stored === undefined ? undefined : providerModelOf(stored.model)?.provider;

  const choice =
    stored !== undefined && provider !== undefined && MADE_ON_PROVIDERS.has(provider)
      ? stored
      : AGENT_DEFAULT_CHOICE;

  const runtimeProvider = providerModelOf(choice.model)?.provider ?? MODEL_PROVIDER.ANTHROPIC;

  return {
    model: choice.model,
    effort: choice.effort,
    runtime: harnessOfProvider(runtimeProvider),
  };
}

/** The member's Chief of Staff in the workspace made where they have none: whether this made it. */
const madeChiefOfStaff = (membership: WorkspaceMembership) =>
  Effect.gen(function* () {
    const preferences = yield* readAccountPreferences(membership.userId);

    return yield* ensureChiefOfStaff(membership, madeOn(preferences?.agent));
  });

/**
 * The member's Chief of Staff in the workspace made where they have none,
 * as a flow they just went through asks (a sign-up, an accepted
 * invitation, a new workspace); a failure is logged and left to the sweep,
 * never failing that flow.
 */
export function chiefOfStaffEnsured(
  membership: WorkspaceMembership,
): Effect.Effect<void, never, DatabaseServices> {
  return catchAllButInterrupt(Effect.asVoid(madeChiefOfStaff(membership)), (cause) =>
    Effect.logWarning(`Chief of Staff not made: ${causeKind(cause)}`),
  );
}

/**
 * The account's Chief of Staff made in each workspace it is in that it has
 * none in, as its own read of its workspaces asks (`live-procedures.ts`),
 * so an account that stood before there were any, or whose make was left
 * undone, has one the moment it opens the app, wherever no sweep runs, as
 * on a Preview. Note that once it has one everywhere this is one indexed
 * read that finds none; a failure is logged and left to the sweep, never
 * failing the read.
 */
export function chiefsOfStaffEnsuredFor(
  userId: string,
): Effect.Effect<void, never, DatabaseServices> {
  return catchAllButInterrupt(
    Effect.flatMap(workspacesWithoutChiefOfStaff(userId), (missing) =>
      Effect.forEach(missing, chiefOfStaffEnsured, { discard: true }),
    ),
    (cause) => Effect.logWarning(`Chiefs of Staff not read: ${causeKind(cause)}`),
  );
}

/**
 * A sweep's worth of members with no Chief of Staff, each made one,
 * answering how many were made. Note that each make is kept from the
 * others, so a member whose make fails is logged and the rest are made.
 */
export const chiefsOfStaffBackfilled = /* @__PURE__ */ Effect.fn("agents/chiefsOfStaffBackfilled")(
  function* () {
    const members = yield* membersWithoutChiefOfStaff(CHIEF_OF_STAFF_BACKFILL.MEMBERS_PER_SWEEP);

    const made = yield* Effect.forEach(
      members,
      (membership) =>
        catchAllButInterrupt(madeChiefOfStaff(membership), (cause) =>
          Effect.as(Effect.logWarning(`Chief of Staff not made: ${causeKind(cause)}`), false),
        ),
      { concurrency: CHIEF_OF_STAFF_BACKFILL.MADE_AT_ONCE },
    );

    return made.filter(Boolean).length;
  },
);
