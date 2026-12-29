import type { DatabaseServices } from "@repo/database/core/query";
import type { MemberDatabase } from "@repo/database/core/scoped-db";
import {
  type InstalledSkill,
  type InstalledSkillFilesRefused,
  type InstalledSkillNameTaken,
  type InstalledSkillRead,
  installSkill,
  readInstalledSkill,
  removeInstalledSkill,
  updateInstalledSkill,
  type WrittenSkill,
} from "@repo/database/models/installed-skill-store";
import type { TaskStoreFailure } from "@repo/database/models/task-store";
import { personalWorkspaceOf } from "@repo/database/models/workspace-store";
import type {
  InstalledSkillContent,
  InstalledSkillCreateRequest,
  InstalledSkillDiscoverRequest,
  InstalledSkillDraftRequest,
  InstalledSkillImportRequest,
  InstalledSkillLinkRequest,
  InstalledSkillSummary,
} from "@repo/features/installed-skill-route-wire";
import {
  INSTALLED_SKILL_SCOPE,
  type InstalledSkillScope,
} from "@repo/features/installed-skill-wire";
import type { SkillForm } from "@repo/features/skill-form";
import { parseSkillPaste } from "@repo/features/skill-paste";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { Data, Effect, Option, Result } from "effect";
import { SqlClient } from "effect/sql";
import { workspaceAs } from "../accounts/workspace-access.js";
import {
  recordServerEvent,
  SERVER_EVENT,
  SERVER_SKILL_ACTION,
  type ServerSkillAction,
} from "../events/server-events.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
  installedSkillRefused,
  pathUuid,
} from "../http/http-effect.js";
import { installedSkillsServed } from "../live/reads/installed-skills.js";
import { discoverRepositorySkills, madeFromLinks } from "./linked-skills.js";
import { madeFromMac } from "./skill-import.js";
import {
  draftOfPaste,
  type InstallAsked,
  type MadeSkill,
  madeFromForm,
  madeFromPaste,
  previewOfPaste,
} from "./skill-paste-install.js";

interface MemberWorkspace {
  readonly id: string;
  readonly personal: boolean;
}

const memberWorkspace = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  workspaceId: string,
): Effect.fn.Return<MemberWorkspace, HostedRefusal, DatabaseServices> {
  const { workspace } = yield* workspaceAs(db, workspaceId, WORKSPACE_ROLE.MEMBER);
  const personal = yield* hostedStoreOrUnavailable(personalWorkspaceOf(db.userId));

  return { id: workspace.id, personal: Option.contains(personal, workspace.id) };
});

const checkedScope = /* @__PURE__ */ Effect.fnUntraced(function* (
  workspace: MemberWorkspace,
  scope: InstalledSkillScope,
): Effect.fn.Return<void, HostedRefusal> {
  if (scope === INSTALLED_SKILL_SCOPE.PERSONAL) return;

  if (workspace.personal) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
});

function summaryOf(skill: InstalledSkill, manageable: boolean): InstalledSkillSummary {
  return {
    id: skill.id,
    scope: skill.scope,
    name: skill.name,
    description: skill.description,
    userInvocable: skill.userInvocable,
    source: skill.source,
    enabled: true,
    ...(skill.organizationId === null ? undefined : { workspaceId: skill.organizationId }),
    installedBy: skill.installedByUserId,
    manageable,
    createdAt: skill.createdAt.getTime(),
    updatedAt: skill.updatedAt.getTime(),
  };
}

function contentOf(skill: InstalledSkillRead): InstalledSkillContent {
  return {
    id: skill.id,
    skillFile: new TextDecoder().decode(skill.skillFile),
    files: skill.files,
  };
}

function txidOf(written: WrittenSkill | undefined): { readonly txid?: string } {
  return written === undefined ? {} : { txid: written.txid };
}

class InstallNotPermitted extends Data.TaggedError("InstallNotPermitted") {}

type Settled<A> = Result.Result<A, HostedRefusal>;

function refusedAs<A>(refusal: HostedRefusal): Effect.Effect<Settled<A>> {
  return Effect.succeed(Result.fail(refusal));
}

function storeWrite<A, R>(
  effect: Effect.Effect<
    A,
    TaskStoreFailure | InstalledSkillNameTaken | InstalledSkillFilesRefused | InstallNotPermitted,
    R
  >,
  name: string | undefined,
): Effect.Effect<A, HostedRefusal, R> {
  const settled = effect.pipe(
    Effect.map((value): Settled<A> => Result.succeed(value)),
    Effect.catchTags({
      InstalledSkillNameTaken: (taken) =>
        refusedAs<A>(installedSkillRefused(HOSTED_REFUSAL.SKILL_NAME_TAKEN, taken.name)),
      InstalledSkillFilesRefused: (refused) =>
        refusedAs<A>(
          installedSkillRefused(HOSTED_REFUSAL.SKILL_FILES_REFUSED, name, refused.reason),
        ),
      InstallNotPermitted: () => refusedAs<A>(HOSTED_REFUSAL.NOT_PERMITTED),
    }),
  );

  return Effect.flatMap(hostedStoreOrUnavailable(settled), (result) =>
    Result.isSuccess(result) ? Effect.succeed(result.success) : Effect.fail(result.failure),
  );
}

const refusedWrite = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  id: string,
): Effect.fn.Return<never, HostedRefusal, DatabaseServices> {
  const readable = yield* hostedStoreOrUnavailable(readInstalledSkill(db, id));

  return yield* Effect.fail(
    Option.isSome(readable) ? HOSTED_REFUSAL.NOT_PERMITTED : HOSTED_REFUSAL.NOT_FOUND,
  );
});

function skillChanged(userId: string, action: ServerSkillAction) {
  return recordServerEvent(SERVER_EVENT.SKILL_CHANGE, { userId }, { action });
}

export interface SkillPasteAsked {
  readonly text: string;
  readonly workspaceId: string;
}

export interface SkillInstallAsked extends SkillPasteAsked, InstallAsked {
  readonly scope: InstalledSkillScope;
}

export const listSkills = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  workspaceId: string,
) {
  const workspace = yield* memberWorkspace(db, workspaceId);

  return {
    skills: yield* hostedStoreOrUnavailable(
      installedSkillsServed.read({ userId: db.userId, input: { workspaceId: workspace.id } }),
    ),
  };
});

export const checkedInstallScope = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  workspaceId: string,
  scope: InstalledSkillScope,
) {
  yield* checkedScope(yield* memberWorkspace(db, workspaceId), scope);
});

export const readSkill = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  id: string,
) {
  const uuid = yield* pathUuid(id);
  const read = yield* hostedStoreOrUnavailable(readInstalledSkill(db, uuid));

  if (Option.isNone(read)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  return contentOf(read.value);
});

export const previewSkillPaste = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  asked: SkillPasteAsked,
) {
  const workspace = yield* memberWorkspace(db, asked.workspaceId);

  return yield* previewOfPaste(db.userId, workspace.id, parseSkillPaste(asked.text));
});

const installMade = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  workspace: MemberWorkspace,
  scope: InstalledSkillScope,
  made: readonly MadeSkill[],
) {
  const owner =
    scope === INSTALLED_SKILL_SCOPE.PERSONAL
      ? { scope: INSTALLED_SKILL_SCOPE.PERSONAL }
      : { scope: INSTALLED_SKILL_SCOPE.WORKSPACE, organizationId: workspace.id };

  const installed = yield* storeWrite(
    Effect.flatMap(SqlClient.SqlClient, (client) =>
      client.withTransaction(
        Effect.forEach(made, (skill) =>
          Effect.flatMap(installSkill(db, { ...skill, owner }), (written) =>
            Option.isSome(written)
              ? Effect.succeed(written.value)
              : Effect.fail(new InstallNotPermitted()),
          ),
        ),
      ),
    ),
    made.length === 1 ? made[0]?.name : undefined,
  );

  yield* skillChanged(db.userId, SERVER_SKILL_ACTION.INSTALL);

  return {
    skills: installed.map((skill) => summaryOf(skill, true)),
    ...txidOf(installed[0]),
  };
});

export const installSkills = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  asked: SkillInstallAsked,
) {
  const workspace = yield* memberWorkspace(db, asked.workspaceId);
  yield* checkedScope(workspace, asked.scope);
  const made = yield* madeFromPaste(db.userId, workspace.id, parseSkillPaste(asked.text), asked);

  return yield* installMade(db, workspace, asked.scope, made);
});

export const importSkill = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  asked: InstalledSkillImportRequest,
) {
  const workspace = yield* memberWorkspace(db, asked.workspaceId);
  yield* checkedScope(workspace, asked.scope);
  const made = yield* madeFromMac(asked);

  return yield* installMade(db, workspace, asked.scope, [made]);
});

export const discoverSkills = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  asked: InstalledSkillDiscoverRequest,
) {
  const workspace = yield* memberWorkspace(db, asked.workspaceId);
  yield* checkedScope(workspace, asked.scope);

  return yield* discoverRepositorySkills(db.userId, { ...asked, workspaceId: workspace.id });
});

export const linkSkills = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  asked: InstalledSkillLinkRequest,
) {
  const workspace = yield* memberWorkspace(db, asked.workspaceId);
  yield* checkedScope(workspace, asked.scope);
  const made = yield* madeFromLinks(db.userId, { ...asked, workspaceId: workspace.id });

  return yield* installMade(db, workspace, asked.scope, made);
});

export const draftSkillPaste = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  asked: InstalledSkillDraftRequest,
) {
  const workspace = yield* memberWorkspace(db, asked.workspaceId);

  return yield* draftOfPaste(db.userId, workspace.id, parseSkillPaste(asked.text), asked.skill);
});

export const createSkill = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  asked: InstalledSkillCreateRequest,
) {
  const workspace = yield* memberWorkspace(db, asked.workspaceId);
  yield* checkedScope(workspace, asked.scope);
  const made = yield* madeFromForm(asked.form);
  const { skills, txid } = yield* installMade(db, workspace, asked.scope, [made]);
  const [skill] = skills;

  if (skill === undefined) return yield* Effect.die(new Error("A skill created wrote none"));

  return { skill, ...(txid === undefined ? undefined : { txid }) };
});

export const updateSkill = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  id: string,
  form: SkillForm,
) {
  const uuid = yield* pathUuid(id);
  const made = yield* madeFromForm(form);
  const written = yield* storeWrite(updateInstalledSkill(db, uuid, made), made.name);

  if (Option.isNone(written)) return yield* refusedWrite(db, uuid);
  yield* skillChanged(db.userId, SERVER_SKILL_ACTION.UPDATE);

  return { skill: summaryOf(written.value, true), txid: written.value.txid };
});

export const removeSkill = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  id: string,
) {
  const uuid = yield* pathUuid(id);
  const removed = yield* hostedStoreOrUnavailable(removeInstalledSkill(db, uuid));

  if (Option.isNone(removed)) return yield* refusedWrite(db, uuid);
  yield* skillChanged(db.userId, SERVER_SKILL_ACTION.REMOVE);

  return { id: uuid, txid: removed.value };
});
