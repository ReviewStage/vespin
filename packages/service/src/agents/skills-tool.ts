import { memberDb } from "@repo/database/core/scoped-db";
import type { Agent } from "@repo/database/models/agent-store";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { INBOX_ASK, INBOX_BOUNDS, SETUP_CARD } from "@repo/features/inbox-wire";
import {
  type InstalledSkillSummary,
  SKILL_PASTE_KIND,
} from "@repo/features/installed-skill-route-wire";
import {
  INSTALLED_SKILL_REFUSAL,
  INSTALLED_SKILL_SCOPE,
  INSTALLED_SKILL_SOURCE,
  type InstalledSkillRefusal,
  type InstalledSkillScope,
  SKILL_SETUP_KEY,
} from "@repo/features/installed-skill-wire";
import { parseSkillPaste } from "@repo/features/skill-paste";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import type { ManagingRole } from "@repo/settings/settings-anchors";
import { ACTION_RESULT_STATUS, type UnparsedWireValue } from "@repo/wire";
import { describeWire } from "@repo/wire/effect";
import { Effect, Result, Schema } from "effect";
import { HOSTED_API_ERROR } from "../core.js";
import type { HostedRefusal } from "../http/http-effect.js";
import {
  checkedInstallScope,
  listSkills,
  previewSkillPaste,
  readSkill,
} from "../installed-skills/installed-skills.js";
import { pinnedSkillCommand } from "../installed-skills/skill-confirms.js";
import {
  type AgentCall,
  agentToolRejected,
  callerAgent,
  FROM_MESSAGE_INPUT,
} from "./agent-tools.js";
import type { InboxSandboxDoor } from "./coder-host/inbox-image.js";
import { setupCardPosted } from "./settings-tool.js";
import { setupAddresseeOf } from "./setup-addressee.js";

const SKILLS_ACTION = {
  LIST: "list",
  READ: "read",
  PREVIEW: "preview",
  INSTALL: "install",
  REMOVE: "remove",
} as const;

const SKILL_FILE_SHOWN_CHARS = 40_000;

const SHORT_SHA_CHARS = 7;

const SKILLS_INPUT = Schema.Struct({
  action: describeWire(
    Schema.Literals(Object.values(SKILLS_ACTION)),
    "list names the skills installed for the member and their workspace; read shows one; " +
      "preview reads a source before installing; install and remove post a card the member " +
      "presses, and nothing changes until they do.",
  ),
  id: Schema.optionalKey(
    describeWire(
      Schema.String.check(Schema.isNonEmpty(), Schema.isMaxLength(INBOX_BOUNDS.MAX_LABEL_CHARS)),
      "The skill's id, as list answers it, for read and remove.",
    ),
  ),
  source: Schema.optionalKey(
    describeWire(
      Schema.String.check(
        Schema.isNonEmpty(),
        Schema.isMaxLength(INBOX_BOUNDS.MAX_OPTION_DETAIL_CHARS),
      ),
      "For preview and install: a GitHub link to a skill's folder or repository, or a " +
        "`skills add` command naming one.",
    ),
  ),
  skills: Schema.optionalKey(
    describeWire(
      Schema.Array(
        Schema.String.check(Schema.isNonEmpty(), Schema.isMaxLength(INBOX_BOUNDS.MAX_LABEL_CHARS)),
      ).check(Schema.isMinLength(1)),
      "For install: the names, as preview answers them, of the skills to install from a " +
        "source that holds several.",
    ),
  ),
  scope: Schema.optionalKey(
    describeWire(
      Schema.Literals(Object.values(INSTALLED_SKILL_SCOPE)),
      "For install: personal, for the member's own agents (the default), or workspace, for " +
        "every member's.",
    ),
  ),
  fromMessage: FROM_MESSAGE_INPUT,
});

const readInput = Schema.decodeUnknownResult(SKILLS_INPUT);

export const SKILLS_TOOL = {
  name: AGENT_TOOL.SKILLS,
  description:
    "Read and change the skills the member's agents load, as Settings › Skills would. " +
    "list, read and preview answer at once. install and remove post a card in your chat " +
    "naming what changes, and only the member's press installs or removes it; its answer " +
    "reaches you as a message. install takes the sources preview read, at the commit it " +
    "read; a pasted SKILL.md is added in Settings › Skills. Offer a skill only when they " +
    "ask for one.",
  inputSchema: SKILLS_INPUT,
} as const;

const SKILLS_REFUSAL = {
  UNREADABLE: "Not run: the input could not be read; check it against the tool's schema.",
  NO_MANAGER: "Not run: only a Manager changes skills.",
  NO_ID: "Not run: read and remove name a skill's id, as list answers it.",
  NO_SOURCE: "Not run: preview and install name a source.",
  NOT_FOUND: "Not run: no skill you reach has that id; list names them.",
  NOT_GITHUB:
    "Not run: that is not a GitHub skill source. A pasted SKILL.md is added in Settings › Skills.",
  UNREACHABLE:
    "Not run: the source could not be read; check the link, and that the repository is reachable.",
  NOT_MANAGEABLE: "Not run: only who installed it, or a workspace admin, can remove it.",
  PERSONAL_WORKSPACE: "Not run: a personal workspace installs skills for its owner alone.",
  SPACED: "Not run: a skill's name or folder holding a space is installed in Settings › Skills.",
  TOO_MANY: "Not run: install fewer skills at once, so the card can name each one.",
  REFUSED: "Not run: that id or source was refused; check it against list or preview.",
  NO_SKILLS: "Not run: no SKILL.md is under that link; link a skill's folder, or one above it.",
  NAME_TAKEN: "Not run: a skill of that name is already installed; remove it first.",
  UNAVAILABLE: "Not run: skills could not be reached just now. The call may be made again.",
} as const;

const SKILL_FILE_REFUSAL = {
  [INSTALLED_SKILL_REFUSAL.NO_SKILL_FILE]: SKILLS_REFUSAL.NO_SKILLS,
  [INSTALLED_SKILL_REFUSAL.SKILL_FILE_INVALID]:
    "Not run: its SKILL.md lacks a valid name and description in its frontmatter.",
  [INSTALLED_SKILL_REFUSAL.TOO_LARGE]:
    "Not run: that link holds too much to read. Link a skill's own folder, or copy it into a " +
    "smaller repository and link that.",
  [INSTALLED_SKILL_REFUSAL.CREDENTIAL]:
    "Not run: the skill holds what looks like a credential, so it is not installed.",
} as const satisfies Record<InstalledSkillRefusal, string>;

const SCOPE_WORDS = {
  [INSTALLED_SKILL_SCOPE.PERSONAL]: "for you",
  [INSTALLED_SKILL_SCOPE.WORKSPACE]: "for everyone in the workspace",
} as const satisfies Record<InstalledSkillScope, string>;

const SCOPE_LEAD = {
  [INSTALLED_SKILL_SCOPE.PERSONAL]: "For you",
  [INSTALLED_SKILL_SCOPE.WORKSPACE]: "For everyone in the workspace",
} as const satisfies Record<InstalledSkillScope, string>;

const SPACED = /\s/u;

const INSTALL_KEY = {
  [INSTALLED_SKILL_SCOPE.PERSONAL]: SKILL_SETUP_KEY.INSTALL_PERSONAL,
  [INSTALLED_SKILL_SCOPE.WORKSPACE]: SKILL_SETUP_KEY.INSTALL_WORKSPACE,
} as const satisfies Record<InstalledSkillScope, string>;

const INSTALL_ROLE = {
  [INSTALLED_SKILL_SCOPE.PERSONAL]: undefined,
  [INSTALLED_SKILL_SCOPE.WORKSPACE]: WORKSPACE_ROLE.ADMIN,
} as const satisfies Record<InstalledSkillScope, ManagingRole | undefined>;

type SkillsInput = typeof SKILLS_INPUT.Type;

function sourceWords(skill: InstalledSkillSummary): string {
  const { source } = skill;

  if (source.type !== INSTALLED_SKILL_SOURCE.GITHUB) return "written";
  const folder = source.path === "" ? "" : `/${source.path}`;

  return `${source.owner}/${source.repo}${folder}`;
}

function rowOf(skill: InstalledSkillSummary) {
  return {
    id: skill.id,
    name: skill.name,
    description: skill.description,
    scope: skill.scope,
    source: sourceWords(skill),
    removable: skill.manageable,
  };
}

function clipped(words: string, max: number): string {
  return words.length <= max ? words : `${words.slice(0, max - 1)}…`;
}

function refusalWords(refusal: HostedRefusal): string {
  switch (refusal.error) {
    case HOSTED_API_ERROR.NOT_FOUND:
      return SKILLS_REFUSAL.NOT_FOUND;
    case HOSTED_API_ERROR.NOT_PERMITTED:
      return SKILLS_REFUSAL.NOT_MANAGEABLE;
    case HOSTED_API_ERROR.INVALID_REQUEST:
      return SKILLS_REFUSAL.REFUSED;
    case HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE:
    case HOSTED_API_ERROR.GITHUB_UNANSWERED:
    case HOSTED_API_ERROR.NO_REPOSITORY:
      return SKILLS_REFUSAL.UNREACHABLE;
    case HOSTED_API_ERROR.SKILL_NAME_TAKEN:
      return SKILLS_REFUSAL.NAME_TAKEN;
    case HOSTED_API_ERROR.SKILL_FILES_REFUSED:
      return refusal.skillRefusal === undefined
        ? SKILLS_REFUSAL.REFUSED
        : SKILL_FILE_REFUSAL[refusal.skillRefusal];
    default:
      return SKILLS_REFUSAL.UNAVAILABLE;
  }
}

const sourcePreview = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  workspaceId: string,
  source: string,
) {
  const preview = yield* previewSkillPaste(yield* memberDb(userId), { text: source, workspaceId });

  return preview.kind === SKILL_PASTE_KIND.SOURCE ? preview : undefined;
});

const runList = /* @__PURE__ */ Effect.fnUntraced(function* (userId: string, workspaceId: string) {
  const { skills } = yield* listSkills(yield* memberDb(userId), workspaceId);

  return { status: ACTION_RESULT_STATUS.ACCEPTED, skills: skills.map(rowOf) };
});

const runRead = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  workspaceId: string,
  id: string,
) {
  const { skills } = yield* listSkills(yield* memberDb(userId), workspaceId);

  if (!skills.some((skill) => skill.id === id)) return agentToolRejected(SKILLS_REFUSAL.NOT_FOUND);

  const content = yield* readSkill(yield* memberDb(userId), id);
  const shown = content.skillFile.slice(0, SKILL_FILE_SHOWN_CHARS);
  const leftOut = content.skillFile.length - shown.length;

  return {
    status: ACTION_RESULT_STATUS.ACCEPTED,
    id: content.id,
    skillFile: shown,
    ...(leftOut === 0 ? undefined : { leftOutChars: leftOut }),
    files: content.files.map((file) => file.path),
  };
});

const runPreview = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  workspaceId: string,
  source: string,
) {
  const preview = yield* sourcePreview(userId, workspaceId, source);

  if (preview === undefined) return agentToolRejected(SKILLS_REFUSAL.NOT_GITHUB);

  if (preview.skills.length === 0) return agentToolRejected(SKILLS_REFUSAL.NO_SKILLS);

  return {
    status: ACTION_RESULT_STATUS.ACCEPTED,
    repository: `${preview.owner}/${preview.repo}`,
    ref: preview.ref,
    sha: preview.sha,
    skills: preview.skills.map((skill) => ({
      name: skill.name,
      ...(skill.description === undefined ? undefined : { description: skill.description }),
      path: skill.path,
      files: skill.fileCount,
    })),
  };
});

function chosenNames(offered: readonly string[], asked: readonly string[] | undefined) {
  if (asked === undefined) {
    return offered.length === 1 ? Result.succeed(offered) : Result.fail(offered);
  }

  return asked.every((name) => offered.includes(name))
    ? Result.succeed(asked)
    : Result.fail(offered);
}

const runInstall = /* @__PURE__ */ Effect.fnUntraced(function* (
  call: AgentCall,
  manager: Agent,
  input: SkillsInput & { readonly source: string },
  sandbox: InboxSandboxDoor,
) {
  const { organizationId: workspaceId } = manager;
  const scope = input.scope ?? INSTALLED_SKILL_SCOPE.PERSONAL;
  const role = INSTALL_ROLE[scope];
  const asker = yield* setupAddresseeOf(manager, input.fromMessage);

  if (Result.isFailure(asker)) return agentToolRejected(asker.failure);

  const addressed =
    role === undefined ? asker : yield* setupAddresseeOf(manager, input.fromMessage, role);

  if (Result.isFailure(addressed)) return agentToolRejected(addressed.failure);
  const addressee = addressed.success;
  const db = yield* memberDb(addressee.userId);
  const scopeChecked = checkedInstallScope(db, workspaceId, scope);

  const scopeRefused = yield* Effect.match(scopeChecked, {
    onFailure: (refusal) => refusal,
    onSuccess: () => undefined,
  });

  if (scopeRefused !== undefined) {
    return agentToolRejected(
      scopeRefused.error === HOSTED_API_ERROR.INVALID_REQUEST
        ? SKILLS_REFUSAL.PERSONAL_WORKSPACE
        : refusalWords(scopeRefused),
    );
  }

  if (asker.success.userId !== addressee.userId) {
    yield* sourcePreview(asker.success.userId, workspaceId, input.source);
  }

  const preview = yield* sourcePreview(addressee.userId, workspaceId, input.source);

  if (preview === undefined) return agentToolRejected(SKILLS_REFUSAL.NOT_GITHUB);

  if (preview.skills.length === 0) return agentToolRejected(SKILLS_REFUSAL.NO_SKILLS);

  const paste = parseSkillPaste(input.source);
  const pasted = paste.kind === SKILL_PASTE_KIND.SOURCE ? paste : undefined;
  const named = input.skills ?? (pasted?.skills.length === 0 ? undefined : pasted?.skills);

  const chosen = chosenNames(
    preview.skills.map((skill) => skill.name),
    named,
  );

  if (Result.isFailure(chosen)) {
    return agentToolRejected(
      `Not run: name which skills to install, among: ${chosen.failure.join(", ")}.`,
    );
  }

  const names = chosen.success;
  const { skills: installed } = yield* listSkills(db, workspaceId);

  const taken = names.filter((name) =>
    installed.some((skill) => skill.scope === scope && skill.name === name),
  );

  if (taken.length > 0) {
    return agentToolRejected(
      `Not run: ${taken.join(", ")} is already installed; remove it first to install it again.`,
    );
  }

  const path = pasted?.path ?? "";
  const title = names.join(", ");

  if ([path, ...names].some((word) => SPACED.test(word))) {
    return agentToolRejected(SKILLS_REFUSAL.SPACED);
  }

  if (title.length > INBOX_BOUNDS.MAX_TITLE_CHARS)
    return agentToolRejected(SKILLS_REFUSAL.TOO_MANY);

  const command = pinnedSkillCommand({
    owner: preview.owner,
    repo: preview.repo,
    sha: preview.sha,
    path,
    skills: names,
  });

  if (command.length > INBOX_BOUNDS.MAX_FIELD_VALUE_CHARS) {
    return agentToolRejected(SKILLS_REFUSAL.TOO_MANY);
  }

  const from = `${preview.owner}/${preview.repo}${path === "" ? "" : `/${path}`}`;
  const lead = `${SCOPE_LEAD[scope]} at ${preview.sha.slice(0, SHORT_SHA_CHARS)}, from `;
  const detail = `${lead}${clipped(from, INBOX_BOUNDS.MAX_OPTION_DETAIL_CHARS - lead.length)}`;

  const ask = {
    type: INBOX_ASK.SETUP,
    card: SETUP_CARD.CONFIRM,
    key: INSTALL_KEY[scope],
    title,
    detail,
    change: { from: "", to: command },
  } as const;

  return yield* setupCardPosted(
    call,
    addressee,
    ask,
    `Install ${title} ${SCOPE_WORDS[scope]}?`,
    sandbox,
  );
});

const runRemove = /* @__PURE__ */ Effect.fnUntraced(function* (
  call: AgentCall,
  manager: Agent,
  { id, fromMessage }: { readonly id: string; readonly fromMessage?: string },
  sandbox: InboxSandboxDoor,
) {
  const asker = yield* setupAddresseeOf(manager, fromMessage);

  if (Result.isFailure(asker)) return agentToolRejected(asker.failure);

  const { skills } = yield* listSkills(
    yield* memberDb(asker.success.userId),
    manager.organizationId,
  );

  const skill = skills.find((each) => each.id === id);

  if (skill === undefined) return agentToolRejected(SKILLS_REFUSAL.NOT_FOUND);

  const addressed = skill.manageable
    ? asker
    : yield* setupAddresseeOf(manager, fromMessage, WORKSPACE_ROLE.ADMIN);

  if (Result.isFailure(addressed)) return agentToolRejected(addressed.failure);

  const ask = {
    type: INBOX_ASK.SETUP,
    card: SETUP_CARD.CONFIRM,
    key: SKILL_SETUP_KEY.REMOVE,
    title: clipped(skill.name, INBOX_BOUNDS.MAX_TITLE_CHARS),
    detail: clipped(
      `Installed ${SCOPE_WORDS[skill.scope]} from ${sourceWords(skill)}`,
      INBOX_BOUNDS.MAX_OPTION_DETAIL_CHARS,
    ),
    change: { from: skill.id, to: "" },
  } as const;

  return yield* setupCardPosted(call, addressed.success, ask, `Remove ${ask.title}?`, sandbox);
});

function answered(call: AgentCall, manager: Agent, input: SkillsInput, sandbox: InboxSandboxDoor) {
  const { userId, organizationId: workspaceId } = manager;
  const { action, id, source } = input;

  switch (action) {
    case SKILLS_ACTION.LIST:
      return runList(userId, workspaceId);
    case SKILLS_ACTION.READ:
      return id === undefined
        ? Effect.succeed(agentToolRejected(SKILLS_REFUSAL.NO_ID))
        : runRead(userId, workspaceId, id);
    case SKILLS_ACTION.PREVIEW:
      return source === undefined
        ? Effect.succeed(agentToolRejected(SKILLS_REFUSAL.NO_SOURCE))
        : runPreview(userId, workspaceId, source);
    case SKILLS_ACTION.INSTALL:
      return source === undefined
        ? Effect.succeed(agentToolRejected(SKILLS_REFUSAL.NO_SOURCE))
        : runInstall(call, manager, { ...input, source }, sandbox);
    case SKILLS_ACTION.REMOVE:
      return id === undefined
        ? Effect.succeed(agentToolRejected(SKILLS_REFUSAL.NO_ID))
        : runRemove(call, manager, { ...input, id }, sandbox);
  }
}

export function runSkills(call: AgentCall, input: UnparsedWireValue, sandbox: InboxSandboxDoor) {
  const read = readInput(input);
  const manager = callerAgent(call.caller);

  if (Result.isFailure(read)) return Effect.succeed(agentToolRejected(SKILLS_REFUSAL.UNREADABLE));

  if (manager === undefined) return Effect.succeed(agentToolRejected(SKILLS_REFUSAL.NO_MANAGER));

  return Effect.catch(answered(call, manager, read.success, sandbox), (refusal) =>
    Effect.succeed(agentToolRejected(refusalWords(refusal))),
  );
}
