import {
  INSTALLED_SKILLS_READ,
  type InstalledSkillLiveRow,
  type InstalledSkillsLiveAnswer,
  installedSkillSummaryOf,
} from "@repo/features/installed-skill-live";
import {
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
  INSTALLED_SKILL_SCOPE,
  INSTALLED_SKILL_SOURCE,
  type InstalledSkillScope,
} from "@repo/features/installed-skill-wire";
import { orderedLiveRows } from "@repo/features/live-read";
import { LIVE_READ, LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import { skillListFields } from "@repo/features/pending-skills-model";
import type { SkillForm } from "@repo/features/skill-form";
import {
  anyBeside,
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
import { type HeldKeeping, type HeldKeptStore, keptAsIs } from "./held-kept.js";
import { type HeldSlice, heldSlice } from "./live-collection.js";
import { followLiveRead, type LiveReadUnanswered } from "./live-read-follow.js";

const INSTALLED_SKILL = fieldKind((row: InstalledSkillLiveRow) => row.id);

export interface InstalledSkillsFollowDependencies {
  readonly seal: (
    workspaceId: string,
    userId: string,
    poll: boolean,
    after?: string,
  ) => Effect.Effect<InstalledSkillsLiveAnswer | LiveReadUnanswered>;
  readonly accountId: () => string | undefined;
  readonly gate: () => boolean;
  readonly pool: EntityPool;
  readonly tell: (held: AppInstalledSkills) => void;
  readonly held?: HeldKeptStore | undefined;
}

const KEPT_SKILLS = 10;

function keptSkills(
  store: HeldKeptStore | undefined,
): HeldKeeping<string, readonly InstalledSkillSummary[]> {
  return keptAsIs(store, {
    read: "installedSkills",
    version: 1,
    entries: KEPT_SKILLS,
    keyOf: (workspaceId: string) => workspaceId,
    schema: Schema.Array(installedSkillSummarySchema),
  });
}

export function skillRowOf({
  workspaceId,
  ...skill
}: InstalledSkillSummary): InstalledSkillLiveRow {
  return { ...skill, workspaceId: workspaceId ?? null };
}

function shownIn(workspaceId: string, row: InstalledSkillLiveRow): boolean {
  return row.workspaceId === null || row.workspaceId === workspaceId;
}

export function heldInstalledSkills(
  dependencies: InstalledSkillsFollowDependencies,
): Effect.Effect<HeldSlice<string>, never, Scope.Scope> {
  return heldSlice<typeof LIVE_READ.INSTALLED_SKILLS, string>({
    slice: LIVE_READ.INSTALLED_SKILLS,
    empty: NO_KEYS_HELD,
    path: (workspaceId) => [workspaceId],
    gate: dependencies.gate,
    follow: (workspaceId, answers) => {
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
          endsFollow: (failure) => failure === INSTALLED_SKILL_CALL_FAILURE.NOT_FOUND,
          beside: () => undefined,
          draw: (rows) =>
            orderedLiveRows(
              INSTALLED_SKILLS_READ.parts.skills,
              rows.filter((row) => shownIn(workspaceId, row)),
            ).map(installedSkillSummaryOf),
          adopts: (row) => shownIn(workspaceId, row),
        },
        answers,
      );
    },
    tell: dependencies.tell,
    kept: keptSkills(dependencies.held),
  });
}

type SkillChange = FieldChange<InstalledSkillLiveRow>;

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

type SkillWrittenView = typeof installedSkillWrittenViewSchema.Type;

export interface SkillUpdate {
  readonly skillId: string;
  readonly form: SkillForm;
  readonly drawn: boolean;
}

export function skillUpdated(
  send: (update: SkillUpdate) => Effect.Effect<SkillWrittenView>,
): WriteDeclaration<InstalledSkillLiveRow, SkillChange, SkillUpdate, SkillWrittenView> {
  return {
    kind: INSTALLED_SKILL,
    keys: ({ skillId }) => [skillId],
    change:
      ({ form, drawn }) =>
      () =>
        drawn ? skillListFields(form) : {},
    send: (update) =>
      Effect.map(send(update), (answer) => {
        if (!("skill" in answer)) return { refused: answer };
        const row = skillRowOf(answer.skill);

        return { answer, txid: answer.txid, taken: () => row };
      }),
  };
}

export function skillWorkspace(
  pool: EntityPool,
  skillId: string,
): { readonly workspaceId: string | null } | undefined {
  const row = pool.row(INSTALLED_SKILL, skillId);

  return row === undefined ? undefined : { workspaceId: row.workspaceId };
}

export interface SkillsAsked<Request> {
  readonly request: Request;
  readonly drawn: readonly InstalledSkillLiveRow[];
}

interface SkillAsking {
  readonly id: string;
  readonly workspaceId: string;
  readonly scope: InstalledSkillScope;
  readonly name: string;
  readonly description: string;
  readonly userInvocable: boolean;
  readonly readerId: string | null;
  readonly now: number;
}

export function pendingSkillRow({
  id,
  workspaceId,
  scope,
  name,
  description,
  userInvocable,
  readerId,
  now,
}: SkillAsking): InstalledSkillLiveRow {
  return {
    id,
    scope,
    name,
    description,
    userInvocable,
    source: { type: INSTALLED_SKILL_SOURCE.TEXT },
    enabled: true,
    workspaceId: scope === INSTALLED_SKILL_SCOPE.WORKSPACE ? workspaceId : null,
    installedBy: readerId,
    manageable: false,
    createdAt: now,
    updatedAt: now,
    pending: true,
  };
}

export function skillsAsked<Request, View extends object>(
  pool: EntityPool,
  send: (request: Request) => Effect.Effect<View>,
  madeOf: (
    view: View,
  ) =>
    | { readonly skills: readonly InstalledSkillSummary[]; readonly txid?: string | undefined }
    | undefined,
): WriteDeclaration<InstalledSkillLiveRow, SkillChange, SkillsAsked<Request>, View> {
  return {
    kind: INSTALLED_SKILL,
    keys: ({ drawn }) => drawn.slice(0, 1).map((row) => row.id),
    change: ({ drawn: [first] }) => (first === undefined ? () => ({}) : { made: first }),
    beside: ({ drawn }) =>
      drawn.slice(1).map((row) =>
        anyBeside({
          kind: INSTALLED_SKILL,
          keys: () => [row.id],
          change: (): SkillChange => ({ made: row }),
          confirmedBy: () => undefined,
          settled: true,
        }),
      ),
    send: ({ request }) =>
      Effect.flatMap(
        send(request),
        (answer): Effect.Effect<Written<SkillChange, View> | Refused<View>> => {
          const made = madeOf(answer);

          if (made === undefined) return Effect.succeed({ refused: answer });

          return Effect.as(
            Effect.forEach(
              made.skills,
              (skill) => pool.write(SKILL_MADE, { row: skillRowOf(skill), txid: made.txid }),
              { concurrency: "unbounded", discard: true },
            ),
            { answer, txid: undefined, settled: true as const },
          );
        },
      ),
  };
}
