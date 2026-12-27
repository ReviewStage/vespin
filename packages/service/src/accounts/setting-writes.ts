import type { MemberDatabase } from "@repo/database/core/scoped-db";
import type { InboxSetupAsk } from "@repo/features/inbox-wire";
import { sandboxSizeWords, sandboxVcpusOf } from "@repo/features/sandbox-size";
import { managesWorkspace } from "@repo/features/workspace-role";
import {
  WORKSPACE_ROLE,
  type Workspace,
  workspaceCreateRequestSchema,
  workspaceSlugProblemOf,
} from "@repo/features/workspace-wire";
import { APP_SETTING_SCHEMA, type AppSettingField, isAppSettingField } from "@repo/settings";
import {
  SETTING_REACH,
  type SettingValue,
  type TieredSetting,
  tieredSettingOf,
} from "@repo/settings/setting-tiers";
import { SETTINGS_SEARCH_ROW } from "@repo/settings/settings-anchors";
import { SANDBOX_VCPU_SIZES } from "@repo/wire";
import { Effect, Schema } from "effect";
import { HOSTED_REFUSAL } from "../http/http-effect.js";
import {
  readSandboxSize,
  sandboxResized,
} from "../workspace-sandbox-size/workspace-sandbox-size.js";
import { readOwnPreferences, writeOwnPreferences } from "./account-preferences.js";
import { accountProcedureSeams } from "./account-seams.js";
import {
  agentDefaultAccepts,
  agentDefaultChoices,
  agentDefaultRead,
  agentDefaultWrite,
  isAgentDefaultKey,
} from "./agent-default-setting.js";
import { experimentRead, experimentWrite } from "./experiment-setting.js";
import { workspaceAs } from "./workspace-access.js";
import { workspaceRename, workspaceSlugSet } from "./workspace-operations.js";

export interface SettingReach {
  readonly db: MemberDatabase;
  readonly workspaceId: string;
}

const isToggle = Schema.is(Schema.Boolean);

const isWords = Schema.is(Schema.String);

const isSettingValue = Schema.is(Schema.Union([Schema.String, Schema.Finite, Schema.Boolean]));

const isWorkspaceName = Schema.is(workspaceCreateRequestSchema.fields.name);

function preferenceField(setting: TieredSetting): AppSettingField | undefined {
  return setting.reach === SETTING_REACH.PREFERENCE && isAppSettingField(setting.key)
    ? setting.key
    : undefined;
}

function preferenceRead(reach: SettingReach, field: AppSettingField) {
  return Effect.map(
    readOwnPreferences(accountProcedureSeams(), reach.db, reach.workspaceId),
    (snapshot) => {
      const shown =
        new Map(Object.entries(snapshot)).get(field) ?? APP_SETTING_SCHEMA[field].default;

      return isSettingValue(shown) ? shown : undefined;
    },
  );
}

function workspaceRead(reach: SettingReach, read: (workspace: Workspace) => SettingValue) {
  return Effect.map(
    workspaceAs(reach.db, reach.workspaceId, WORKSPACE_ROLE.MEMBER),
    ({ workspace }) => read(workspace),
  );
}

export function settingRead(reach: SettingReach, setting: TieredSetting) {
  const field = preferenceField(setting);

  if (field !== undefined) return preferenceRead(reach, field);

  if (setting.experiment !== undefined) return experimentRead(reach, setting.experiment);

  if (isAgentDefaultKey(setting.key)) return agentDefaultRead(reach, setting.key);

  switch (setting.key) {
    case SETTINGS_SEARCH_ROW.WORKSPACE_RENAME:
      return workspaceRead(reach, (workspace) => workspace.name);
    case SETTINGS_SEARCH_ROW.WORKSPACE_SLUG:
      return workspaceRead(reach, (workspace) => workspace.slug ?? "");
    case SETTINGS_SEARCH_ROW.ENVIRONMENT_SANDBOX:
      return Effect.map(readSandboxSize(reach.db, reach.workspaceId), (size) => size.vcpus);
    default:
      return Effect.succeed(undefined);
  }
}

export function settingWritable(setting: TieredSetting): boolean {
  return (
    preferenceField(setting) !== undefined ||
    setting.experiment !== undefined ||
    isAgentDefaultKey(setting.key) ||
    setting.key === SETTINGS_SEARCH_ROW.WORKSPACE_RENAME ||
    setting.key === SETTINGS_SEARCH_ROW.WORKSPACE_SLUG ||
    setting.key === SETTINGS_SEARCH_ROW.ENVIRONMENT_SANDBOX
  );
}

type SettingChoices =
  | readonly { readonly value: SettingValue; readonly label: string }[]
  | undefined;

export function settingChoices(reach: SettingReach, setting: TieredSetting) {
  if (isAgentDefaultKey(setting.key)) return agentDefaultChoices(reach, setting.key);

  if (setting.key === SETTINGS_SEARCH_ROW.ENVIRONMENT_SANDBOX) {
    return Effect.succeed<SettingChoices>(
      SANDBOX_VCPU_SIZES.map((vcpus) => ({ value: vcpus, label: sandboxSizeWords(vcpus) })),
    );
  }

  return Effect.succeed<SettingChoices>(
    setting.options?.map(({ value, label }) => ({ value, label })),
  );
}

export function settingAccepts(reach: SettingReach, setting: TieredSetting, value: SettingValue) {
  if (isAgentDefaultKey(setting.key)) return agentDefaultAccepts(reach, setting.key, value);

  return Effect.succeed(settingTakes(setting, value));
}

function settingTakes(setting: TieredSetting, value: SettingValue): boolean {
  if (setting.options !== undefined) return setting.options.some((each) => each.value === value);

  switch (setting.key) {
    case SETTINGS_SEARCH_ROW.WORKSPACE_RENAME:
      return isWorkspaceName(value);
    case SETTINGS_SEARCH_ROW.WORKSPACE_SLUG:
      return isWords(value) && workspaceSlugProblemOf(value) === undefined;
    case SETTINGS_SEARCH_ROW.ENVIRONMENT_SANDBOX:
      return sandboxVcpusOf(String(value)) !== undefined;
    default:
      return isToggle(value);
  }
}

export function settingWrite(reach: SettingReach, setting: TieredSetting, value: SettingValue) {
  const { db, workspaceId } = reach;
  const field = preferenceField(setting);

  if (field !== undefined) {
    return Effect.asVoid(
      writeOwnPreferences(accountProcedureSeams(), db, { workspaceId, [field]: value }),
    );
  }

  if (setting.experiment !== undefined) {
    return experimentWrite(reach, setting.experiment, value === true);
  }

  if (isAgentDefaultKey(setting.key)) return agentDefaultWrite(reach, setting.key, value);

  const vcpus = sandboxVcpusOf(String(value));

  switch (setting.key) {
    case SETTINGS_SEARCH_ROW.WORKSPACE_RENAME:
      return Effect.asVoid(workspaceRename(db, workspaceId, String(value)));
    case SETTINGS_SEARCH_ROW.WORKSPACE_SLUG:
      return Effect.asVoid(workspaceSlugSet(db, workspaceId, String(value)));
    case SETTINGS_SEARCH_ROW.ENVIRONMENT_SANDBOX:
      return vcpus === undefined
        ? Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST)
        : Effect.asVoid(sandboxResized(db, workspaceId, vcpus));
    default:
      return Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  }
}

function roleAllows(setting: TieredSetting, workspace: Workspace): boolean {
  if (setting.role === WORKSPACE_ROLE.OWNER) return workspace.role === WORKSPACE_ROLE.OWNER;

  return setting.role === undefined || managesWorkspace(workspace);
}

export function roleRefusal(setting: TieredSetting): string {
  const who = setting.role === WORKSPACE_ROLE.OWNER ? "the owner" : "an owner or an admin";

  return `Only ${who} of the workspace can change ${setting.label}.`;
}

export function workspaceRefusal(setting: TieredSetting, workspace: Workspace): string | undefined {
  if (setting.key === SETTINGS_SEARCH_ROW.WORKSPACE_RENAME && workspace.personal === true) {
    return `A personal workspace keeps its ${setting.label}.`;
  }

  return roleAllows(setting, workspace) ? undefined : roleRefusal(setting);
}

export const confirmedSettingWrite = /* @__PURE__ */ Effect.fnUntraced(function* (
  reach: SettingReach,
  ask: InboxSetupAsk,
) {
  if (ask.change === undefined) return Effect.void;
  const setting = tieredSettingOf(ask.key);

  if (setting === undefined) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  const to = ask.change.to;

  if (!(yield* settingAccepts(reach, setting, to))) {
    return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  }

  if (setting.role !== undefined) {
    const { workspace } = yield* workspaceAs(reach.db, reach.workspaceId, WORKSPACE_ROLE.MEMBER);

    if (workspaceRefusal(setting, workspace) !== undefined) {
      return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
    }
  }

  return settingWrite(reach, setting, to);
});
