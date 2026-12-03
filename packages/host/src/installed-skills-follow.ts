import { skillHead, skillRefusal } from "@repo/features/installed-skill-check";
import {
  INSTALLED_SKILLS_READ,
  type InstalledSkillLiveRow,
  type InstalledSkillsLiveAnswer,
  installedSkillsOfLiveRows,
} from "@repo/features/installed-skill-live";
import {
  type InstalledSkillCreateRequest,
  type InstalledSkillSummary,
  installedSkillSummarySchema,
} from "@repo/features/installed-skill-route-wire";
import {
  INSTALLED_SKILL_CALL_FAILURE,
  type InstalledSkillIdParams,
  type InstalledSkillRemovedView,
  type installedSkillWrittenViewSchema,
} from "@repo/features/installed-skill-view";
import {
  INSTALLED_SKILL_MAIN_FILE,
  INSTALLED_SKILL_SCOPE,
  INSTALLED_SKILL_SOURCE,
} from "@repo/features/installed-skill-wire";
import { type LIVE_READ, LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import { type SkillForm, skillFileOfForm } from "@repo/features/skill-form";
import {
  type EntityPool,
  type FieldChange,
  fieldKind,
  type Refused,
  ROW_GONE,
  type WriteDeclaration,
  type Written,
} from "@repo/sync";
import { Effect, Schema, type Scope } from "effect";
import { type AppInstalledSkills, NO_KEYS_HELD } from "./app-state.js";
import { type HeldKept, type HeldKeptStore, keptHeld, NOT_STORED } from "./held-kept.js";
import { type HeldSlice, heldSlice } from "./live-collection.js";
import { firstOfEachId, followLiveRead, type LiveReadUnanswered } from "./live-read-follow.js";

/**
 * installed-skills-follow.ts -- the skills the account sees in each workspace the windows hold, followed over the service's held poll into the sync engine's pool by their ids, told whole on their app-state slice, and every write to one drawn over them the moment it is asked.
 *
 * Settings › Skills holds its workspace's skills, the workspace's and the
 * reader's own, and the host follows them while any window holds them and a
 * while after (`heldSlice`), so a skill a teammate installs or removes draws
 * on every open page within the service's coalesce window.
 * Each skill is one row of the pool (`@repo/sync`), by its id, however many
 * workspaces' reads hold it: a personal skill stands in every held
 * workspace's read, so one write to it draws in each. Each workspace draws
 * the rows it holds as the held read answers them
 * (`@repo/features/installed-skill-live`), but those another workspace's
 * scope names, followed as every pool read is (`followLiveRead`).
 *
 * A removal is a write the pool draws over its skill at once, standing
 * until every read holding it carries the transaction, and taken back where
 * the service refused it. An install draws from its answer, since the
 * service reads the paste afresh and mints the ids: its skills are made rows
 * every held read whose scope they are in shows, each standing until those
 * reads carry it.
 *
 * Under Instant surfaces a skill the form creates is drawn at once, under a
 * key the host mints, with the name, description, and invocation the
 * service will read off its `SKILL.md` (`skillCreated`); once the service
 * answers, it stands as the skill the service made until the reads carry
 * it under its own id, and a refusal takes it back. A form's save is drawn
 * over its skill at once the same way (`skillUpdated`). Only the skill's
 * list fields are drawn, never its instructions, and a write drawn is never
 * kept on the device.
 *
 * A read the service did not answer is told unanswered and asked for again
 * after `LIVE_RESTART`, as a follow that stops is. One of a workspace the
 * account is no member of is told unanswered and ends; one refused because
 * the session is no longer the account the follow started for ends unsaid,
 * and the next sign-in follows it again.
 */

/** A skill as the pool holds it, by its id, every write to it a change of its fields, its deletion, or its making. */
const INSTALLED_SKILL = fieldKind((row: InstalledSkillLiveRow) => row.id);

export interface InstalledSkillsFollowDependencies {
  /** The skills one workspace shows sealed for `userId`, its rows inline at the poll address where it polls, held past `after` where it names one. */
  readonly seal: (
    workspaceId: string,
    userId: string,
    poll: boolean,
    after?: string,
  ) => Effect.Effect<InstalledSkillsLiveAnswer | LiveReadUnanswered>;
  /** The account signed in, which every seal names; none while nobody is. */
  readonly accountId: () => string | undefined;
  /** Whether the account gate stands open, so a follow may read. */
  readonly gate: () => boolean;
  /** The sync engine's pool, which each held workspace's skills stand in while it is followed. */
  readonly pool: EntityPool;
  readonly tell: (held: AppInstalledSkills) => void;
  /** Where the account keeps each workspace's skills last read across a launch; none keeps nothing past the session. */
  readonly held?: HeldKeptStore | undefined;
}

/** How many workspaces keep their skills across a launch, the oldest kept let go first. */
const KEPT_SKILLS = 10;

/** Each workspace's skills last read, kept in `store` by the workspace, so Settings › Skills draws them at once on a launch. */
function keptSkills(store: HeldKeptStore): HeldKept<string, readonly InstalledSkillSummary[]> {
  return keptHeld(store, {
    read: "installedSkills",
    version: 1,
    entries: KEPT_SKILLS,
    keyOf: (workspaceId: string) => workspaceId,
    schema: Schema.Array(installedSkillSummarySchema),
    keptOf: (skills: readonly InstalledSkillSummary[]) => skills,
    rowsOf: (skills): readonly InstalledSkillSummary[] => skills,
  });
}

/** A skill's row as a write's answer says it stands. */
export function skillRowOf({
  workspaceId,
  ...skill
}: InstalledSkillSummary): InstalledSkillLiveRow {
  return { ...skill, workspaceId: workspaceId ?? null };
}

/** Whether a skill is one the workspace shows: the reader's own, or the workspace's. */
function shownIn(workspaceId: string, row: InstalledSkillLiveRow): boolean {
  return row.workspaceId === null || row.workspaceId === workspaceId;
}

/**
 * The held lifetime over every workspace's skills the windows hold
 * (`heldSlice`), keyed by the workspace, told whole on their slice: each
 * workspace's read as its follow last told it, kept where a later read does
 * not answer, and failed where it never answered.
 */
export function heldInstalledSkills(
  dependencies: InstalledSkillsFollowDependencies,
): Effect.Effect<HeldSlice<string>, never, Scope.Scope> {
  return heldSlice<typeof LIVE_READ.INSTALLED_SKILLS, string>({
    empty: NO_KEYS_HELD,
    path: (workspaceId) => [workspaceId],
    gate: dependencies.gate,
    follow: (workspaceId, answers) => {
      // The account the follow starts for, which every seal names, so one under another's session is refused as signed out.
      const userId = dependencies.accountId();

      return followLiveRead(
        {
          seal: (poll, after) =>
            userId === undefined
              ? Effect.succeed(LIVE_SIGNED_OUT)
              : dependencies.seal(workspaceId, userId, poll, after),
          rows: INSTALLED_SKILLS_READ.rows,
          part: "skills",
          pool: dependencies.pool,
          kind: INSTALLED_SKILL,
          // Note that a workspace the account is no member of ends the follow, told unanswered.
          endsFollow: (failure) => failure === INSTALLED_SKILL_CALL_FAILURE.NOT_FOUND,
          // Note that each workspace draws the rows it shows, though another workspace's read holds them too, and adopts a skill an install made in its scope.
          draw: (rows) =>
            installedSkillsOfLiveRows(
              firstOfEachId(rows.filter((row) => shownIn(workspaceId, row))),
            ),
          adopts: (row) => shownIn(workspaceId, row),
        },
        answers,
      );
    },
    tell: dependencies.tell,
    kept: dependencies.held === undefined ? NOT_STORED : keptSkills(dependencies.held),
  });
}

/** A change to a skill's row. */
type SkillChange = FieldChange<InstalledSkillLiveRow>;

/** A skill removed, gone at once from every read holding it, sent as `send` asks; a refusal puts it back. */
export function skillRemoved(
  send: (removal: InstalledSkillIdParams) => Effect.Effect<InstalledSkillRemovedView>,
): WriteDeclaration<
  InstalledSkillLiveRow,
  SkillChange,
  InstalledSkillIdParams,
  InstalledSkillRemovedView
> {
  return {
    kind: INSTALLED_SKILL,
    keys: (removal) => [removal.skillId],
    change: () => () => ROW_GONE,
    send: (removal) =>
      Effect.map(send(removal), (answer) =>
        "id" in answer ? { answer, txid: answer.txid } : { refused: answer },
      ),
  };
}

/**
 * A skill an install made, drawn on every held read whose scope it is in
 * until each carries the install's transaction, or taken as the service
 * answered it where a read hands no wait.
 */
export const SKILL_MADE: WriteDeclaration<
  InstalledSkillLiveRow,
  SkillChange,
  { readonly row: InstalledSkillLiveRow; readonly txid: string | undefined },
  void
> = {
  kind: INSTALLED_SKILL,
  keys: ({ row }) => [row.id],
  change: ({ row }) => ({ made: row }),
  send: ({ txid }) => Effect.succeed({ answer: undefined, txid }),
};

/** What a write of a skill's form answers: the skill as the service wrote it, or why it refused. */
type SkillWrittenView = typeof installedSkillWrittenViewSchema.Type;

/** The fields of a skill's row its form sets, as the service reads them off the `SKILL.md` the form writes. */
function formFields(
  form: SkillForm,
): Pick<InstalledSkillLiveRow, "name" | "description" | "userInvocable"> {
  const { name, description, userInvocable } = skillHead(skillFileOfForm(form), "");

  return { name, description, userInvocable };
}

/**
 * Whether a form may be drawn before the service answers: its `SKILL.md`
 * passes the checks the service makes of it (`skillRefusal`). Note that one
 * holding what looks like a credential is never drawn, since what is drawn
 * goes out to the windows before the service's own check refuses it.
 */
export function drawsAtOnce(form: SkillForm): boolean {
  const file = skillFileOfForm(form);

  return (
    skillRefusal(skillHead(file, ""), [
      { path: INSTALLED_SKILL_MAIN_FILE, bytes: new TextEncoder().encode(file) },
    ]) === undefined
  );
}

/** A skill a form creates, as it is drawn before the service answers: under `id`, a key minted for it, `installedBy` the reader, at `now`. */
export function skillDrawn(
  made: InstalledSkillCreateRequest,
  id: string,
  installedBy: string | undefined,
  now: number,
): InstalledSkillLiveRow {
  return {
    id,
    scope: made.scope,
    ...formFields(made.form),
    source: { type: INSTALLED_SKILL_SOURCE.TEXT },
    enabled: true,
    workspaceId: made.scope === INSTALLED_SKILL_SCOPE.PERSONAL ? null : made.workspaceId,
    installedBy: installedBy ?? null,
    manageable: true,
    createdAt: now,
    updatedAt: now,
  };
}

/** A skill created from a form, and the row it is drawn as while the service has not answered. */
export interface SkillCreate {
  readonly made: InstalledSkillCreateRequest;
  readonly drawn: InstalledSkillLiveRow;
}

/**
 * A skill a form creates, drawn at once on every held read whose scope it is
 * in under the key minted for it, sent as `send` asks. Note that the service
 * mints the skill's own id, so once it answers the made row stands as the
 * skill it answered, each read drawing it once beside its own
 * (`firstOfEachId`), until the reads carry its transaction; a read that
 * hands no wait is laid the skill under its own id (`landed`, once) before
 * the made row stands down. A refusal takes it back.
 */
export function skillCreated(
  send: (made: InstalledSkillCreateRequest) => Effect.Effect<SkillWrittenView>,
  landed: (row: InstalledSkillLiveRow, txid: string | undefined) => Effect.Effect<void>,
): WriteDeclaration<InstalledSkillLiveRow, SkillChange, SkillCreate, SkillWrittenView> {
  return {
    kind: INSTALLED_SKILL,
    keys: ({ drawn }) => [drawn.id],
    change: ({ drawn }) => ({ made: drawn }),
    send: ({ made }) =>
      Effect.flatMap(
        send(made),
        (
          answer,
        ): Effect.Effect<Written<SkillChange, SkillWrittenView> | Refused<SkillWrittenView>> => {
          if (!("skill" in answer)) return Effect.succeed({ refused: answer });
          const row = skillRowOf(answer.skill);

          return Effect.map(Effect.cached(landed(row, answer.txid)), (carried) => ({
            answer,
            txid: answer.txid,
            standsAs: { made: row },
            taken: () => ({}),
            carried,
          }));
        },
      ),
  };
}

/** A skill's form saved, its list fields drawn over it at once from the form. */
export interface SkillUpdate {
  readonly skillId: string;
  readonly form: SkillForm;
}

/**
 * A skill's form saved, its name, description, and invocation drawn over the
 * skill at once on every read holding it, sent as `send` asks, and the skill
 * as the service answered it taken where a read hands no wait; a refusal
 * puts the old fields back.
 */
export function skillUpdated(
  send: (update: SkillUpdate) => Effect.Effect<SkillWrittenView>,
): WriteDeclaration<InstalledSkillLiveRow, SkillChange, SkillUpdate, SkillWrittenView> {
  return {
    kind: INSTALLED_SKILL,
    keys: ({ skillId }) => [skillId],
    change:
      ({ form }) =>
      () =>
        formFields(form),
    send: (update) =>
      Effect.map(send(update), (answer) => {
        if (!("skill" in answer)) return { refused: answer };
        const row = skillRowOf(answer.skill);

        return { answer, txid: answer.txid, taken: () => row };
      }),
  };
}

/** The workspace a skill some held read shows belongs to: its own, or none for one of the reader's own; undefined where no read holds it. */
export function skillWorkspace(
  pool: EntityPool,
  skillId: string,
): { readonly workspaceId: string | null } | undefined {
  const row = pool.row(INSTALLED_SKILL, skillId);

  return row === undefined ? undefined : { workspaceId: row.workspaceId };
}
