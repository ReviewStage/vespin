import { memberDb } from "@repo/database/core/scoped-db";
import type { Agent } from "@repo/database/models/agent-store";
import { commandMachinesOf } from "@repo/database/models/machine-command-store";
import {
  listAccountProviderKeyRows,
  type ProviderKeyRow,
  setProviderKeyForAgents,
} from "@repo/database/models/provider-key-store";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { AGENT_KIND } from "@repo/features/agent-wire";
import {
  INBOX_ASK,
  INBOX_BOUNDS,
  type InboxSetupAsk,
  SETUP_CARD,
  type SetupCard,
  type SetupDestination,
} from "@repo/features/inbox-wire";
import { INTEGRATION_ROW_STATUS } from "@repo/features/integration-row-wire";
import {
  INTEGRATION_GRANT,
  INTEGRATION_GRANT_OF,
  INTEGRATION_PROVIDER_LIST,
  INTEGRATION_STATUS,
} from "@repo/features/integration-wire";
import { MACHINE_COMMAND_MODE } from "@repo/features/machine-command-wire";
import { MANAGER_CHAT_INTENT } from "@repo/features/manager-chat-live";
import { MENTION_KIND } from "@repo/features/mention-link";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { SETUP_RESULT } from "@repo/features/tool-call-model";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import {
  APP_SETTING_SCHEMA,
  isWorkingStyle,
  isWorkingStyleLoosening,
  SETTING_TIER,
  type SettingTier,
} from "@repo/settings";
import {
  SETTING_REACH,
  type SettingValue,
  settingValueLabel,
  TIERED_SETTINGS,
  type TieredSetting,
  tieredSettingOf,
} from "@repo/settings/setting-tiers";
import { PLAN_USE, SETTINGS_SEARCH_ROW } from "@repo/settings/settings-anchors";
import { SETTINGS_PAGE_TITLE } from "@repo/settings/settings-views";
import { ACTION_RESULT_STATUS, type UnparsedWireValue, unparsedWire } from "@repo/wire";
import { describeWire } from "@repo/wire/effect";
import { Effect, Option, Result, Schema } from "effect";
import { isAgentDefaultKey } from "../accounts/agent-default-setting.js";
import {
  type CommandsMachine,
  commandsMachinesOf,
  machinesNamed,
} from "../accounts/machine-commands-setting.js";
import { plansNamed, planTitle, planUsageRead } from "../accounts/plan-usage-setting.js";
import {
  roleRefusal,
  type SettingReach,
  settingAccepts,
  settingChoices,
  settingRead,
  settingWritable,
  settingWrite,
  workspaceRefusal,
} from "../accounts/setting-writes.js";
import { workspaceAs } from "../accounts/workspace-access.js";
import { HOSTED_API_ERROR } from "../core.js";
import { hostedStoreOrUnavailable } from "../http/http-effect.js";
import { readOpenSetupAsks } from "../inbox/inbox-store.js";
import { githubIntegrationStatus } from "../integrations/github-integration.js";
import { accountIntegrationConnect } from "../integrations/integration-connect.js";
import { readIntegrationConnections } from "../integrations/integration-store.js";
import {
  type AgentCall,
  agentToolRejected,
  callerAgent,
  FROM_MESSAGE_INPUT,
} from "./agent-tools.js";
import { soleAskerOf } from "./coder-host/from-message.js";
import type { InboxSandboxDoor } from "./coder-host/inbox-image.js";
import { turnThreadOf } from "./coder-host/manager-chat-row.js";
import { type ChatSend, sentToUser } from "./coder-host/send-to-user-tool.js";
import { type SetupAddressee, setupAddresseeOf } from "./setup-addressee.js";
import { workspaceStepOf, writtenMention } from "./written-mentions.js";

const SETTINGS_ACTION = {
  LIST: "list",
  GET: "get",
  SET: "set",
} as const;

type SettingsAction = (typeof SETTINGS_ACTION)[keyof typeof SETTINGS_ACTION];

const CONNECT_REASON_MAX_CHARS = 140;

const SETTINGS_INPUT = Schema.Struct({
  action: describeWire(
    Schema.Literals(Object.values(SETTINGS_ACTION)),
    "list names every setting you reach; get reads one, with its options; set changes one.",
  ),
  key: Schema.optionalKey(
    describeWire(
      Schema.String.check(Schema.isNonEmpty(), Schema.isMaxLength(INBOX_BOUNDS.MAX_LABEL_CHARS)),
      "The setting's key, as list answers it, for get and set.",
    ),
  ),
  value: Schema.optionalKey(
    describeWire(
      Schema.Union([
        Schema.String.check(Schema.isMaxLength(INBOX_BOUNDS.MAX_FIELD_VALUE_CHARS)),
        Schema.Finite,
        Schema.Boolean,
      ]),
      "For set: one of get's option values, true or false for a switch, or the words for a " +
        "name. An integration or a credential takes none.",
    ),
  ),
  machine: Schema.optionalKey(
    describeWire(
      Schema.String.check(Schema.isNonEmpty(), Schema.isMaxLength(INBOX_BOUNDS.MAX_LABEL_CHARS)),
      `For set on ${SETTINGS_SEARCH_ROW.MACHINE_COMMANDS}: the member's machine to change, by its ` +
        "id or name; leave it out where they have one.",
    ),
  ),
  plan: Schema.optionalKey(
    describeWire(
      Schema.String.check(Schema.isNonEmpty(), Schema.isMaxLength(INBOX_BOUNDS.MAX_LABEL_CHARS)),
      `For set on ${SETTINGS_SEARCH_ROW.PLAN_USAGE}: the plan or key to change, by the id get ` +
        "answers, or by its label or provider where only one has it.",
    ),
  ),
  reason: Schema.optionalKey(
    describeWire(
      Schema.String.check(Schema.isNonEmpty(), Schema.isMaxLength(CONNECT_REASON_MAX_CHARS)),
      "For set on an integration: one short sentence its Connect card carries in place of the " +
        "generic line, naming the integration and saying what you will do once it is connected.",
    ),
  ),
  fromMessage: FROM_MESSAGE_INPUT,
});

const readInput = Schema.decodeUnknownResult(SETTINGS_INPUT);

const PLAN_USAGE_WORDS =
  `get ${SETTINGS_SEARCH_ROW.PLAN_USAGE} answers each plan and key the member who asked connected in this ` +
  "workspace: its id, its status, whether agents may use it (forAgents, false while paused), the " +
  "percent used of each window (300 minutes is the 5-hour one, 10080 the 7-day one) with when it " +
  "resets, the percent they stop it at, and its reset credits. usageHeardAt says how old the " +
  "numbers are.";

const PLAN_PAUSE_WORDS =
  `set ${SETTINGS_SEARCH_ROW.PLAN_USAGE} with plan and value ${PLAN_USE.PAUSED} keeps new turns off that plan ` +
  `or key while its usage is still read, and ${PLAN_USE.ACTIVE} brings it back. Its card has no Undo: set it back instead.`;

export const SETTINGS_TOOL = {
  name: AGENT_TOOL.SETTINGS,
  description:
    `Read and change the member's ${PRODUCT_NAME} settings and integrations, as Settings would. ` +
    "Each setting's tier decides what set does, never you: just-do changes it at once and " +
    "answers it done, with Undo on its card; ask posts a card in your chat, and nothing " +
    "changes until they press its button; click-elsewhere posts a card that opens the sign-in or " +
    "the field, since a secret never passes through you (an integration's key is its " +
    "provider, such as gmail); never, or a setting their role cannot change, answers " +
    "can't-here with where it lives. The member can change a setting themselves at any time, so " +
    "get it again right before you ask them to change it: " +
    `get on ${SETTINGS_SEARCH_ROW.MACHINE_COMMANDS} answers each of their machines with its ` +
    "commandMode now (never, ask, or always). A card's answer reaches you as a message. Never write " +
    "steps to follow in Settings for a change set can make. Offer a " +
    "setting only when they ask for it, or right after a call failed for lack of it. Offer a " +
    "Connect card only when the missing integration blocks what they asked for, or they ask " +
    "to connect it, and at most one a turn unless they asked for several; name access that " +
    `would merely help in plain words instead. ${PLAN_USAGE_WORDS} ${PLAN_PAUSE_WORDS}`,
  inputSchema: SETTINGS_INPUT,
} as const;

const CODER_SETTINGS_TOOL = {
  name: AGENT_TOOL.SETTINGS,
  description: `Read the member's plan usage. ${PLAN_USAGE_WORDS} Only a manager changes it, or reads or changes any other setting.`,
  inputSchema: SETTINGS_INPUT,
} as const;

export function settingsToolOf(manager: boolean) {
  return manager ? SETTINGS_TOOL : CODER_SETTINGS_TOOL;
}

const SETTINGS_REFUSAL = {
  UNREADABLE: "Not run: the input could not be read; check it against the tool's schema.",
  NO_KEY: "Not run: get and set name a setting's key, as list answers it.",
  UNKNOWN: "Not run: no setting has that key; list names them.",
  NOT_TAKEN: "Not set: the setting does not take that value; get lists what it takes.",
  NO_MACHINE: "Not set: the member has no machine that takes commands.",
  WHICH_MACHINE: (machines: readonly CommandsMachine[]) =>
    `Not set: name one of the member's machines in \`machine\`: ${machines
      .map(({ shownName, id }) => `${shownName}, id "${id}"`)
      .join("; ")}.`,
  UNNAMED_REASON:
    "Not posted: a reason names the integration, as Slack shows the reason without the card's title.",
  NO_MANAGER: "Not run: only a Manager changes settings.",
  CODER_KEY: `Not run: a coding agent reads only ${SETTINGS_SEARCH_ROW.PLAN_USAGE}; only a manager changes it, or reads or changes other settings.`,
  WHICH_PLAN: (rows: readonly ProviderKeyRow[]) =>
    rows.length === 0
      ? "Not set: the member has no plan or key connected in this workspace."
      : `Not set: name one of the member's plans or keys in \`plan\`: ${rows
          .map((row) => `${planTitle(row)}, id "${row.id}"`)
          .join("; ")}.`,
  NO_SOLE_ASKER:
    "Not run: plan usage is read and changed only for the member who asks, and this turn was asked by " +
    "several people, or by someone in Slack with no account here. Have the member ask again on " +
    "their own, or open Settings › Agents.",
  UNAVAILABLE: "Not run: the setting could not be reached just now. The call may be made again.",
} as const;

const WAITING = "The card waits on their click; their answer reaches you as a message.";

const ADDRESSED_WAITING =
  "The card waits on the click of the member `to` names, who may not be the one who asked; " +
  "their answer reaches you as a message.";

function settingRow(setting: TieredSetting) {
  return {
    key: setting.key,
    label: setting.label,
    page: SETTINGS_PAGE_TITLE[setting.place.link.page],
    tier: setting.tier,
  };
}

function cantHere(setting: TieredSetting, reason: string) {
  return {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason,
    setup: { kind: SETUP_RESULT.CANT, key: setting.key, title: setting.label, reason },
  };
}

function reachedBy(agent: Agent, setting: TieredSetting, action: SettingsAction): boolean {
  return (
    agent.kind === AGENT_KIND.MANAGER ||
    (setting.key === SETTINGS_SEARCH_ROW.PLAN_USAGE && action !== SETTINGS_ACTION.SET)
  );
}

function whereItLives(setting: TieredSetting): string {
  return `Settings › ${SETTINGS_PAGE_TITLE[setting.place.link.page]}`;
}

function providerOf(setting: TieredSetting) {
  return INTEGRATION_PROVIDER_LIST.find((each) => each === setting.key);
}

const offeredSettings = /* @__PURE__ */ Effect.fnUntraced(function* (userId: string) {
  const connect = yield* hostedStoreOrUnavailable(accountIntegrationConnect(userId));

  return (setting: TieredSetting) => {
    const provider = providerOf(setting);

    return (
      provider === undefined ||
      INTEGRATION_GRANT_OF[provider] === INTEGRATION_GRANT.GITHUB_SIGN_IN ||
      connect[provider].configured
    );
  };
});

function cantReason(setting: TieredSetting): string | undefined {
  if (setting.tier === SETTING_TIER.NEVER) {
    return `${setting.label} is done in ${whereItLives(setting)}, not here.`;
  }

  if (setting.reach === SETTING_REACH.DEVICE) {
    return `${setting.label} is kept on each device, in ${whereItLives(setting)}.`;
  }

  return undefined;
}

function words(setting: TieredSetting, value: SettingValue): string {
  return settingValueLabel(setting.key, value);
}

const isTyped = Schema.is(Schema.String);

function changeWords(setting: TieredSetting, change: NonNullable<InboxSetupAsk["change"]>): string {
  if (setting.options === undefined && !isAgentDefaultKey(setting.key) && isTyped(change.to)) {
    return `Change ${setting.label} to what this card shows?`;
  }

  return `Change ${setting.label} to ${words(setting, change.to)}?`;
}

function destinationOf(setting: TieredSetting, workspaceId: string): SetupDestination {
  const { link, anchor } = setting.place;

  return {
    page: link.page,
    ...(link.sub === undefined ? undefined : { sub: link.sub }),
    anchor,
    workspaceId,
  };
}

function namesSetting(reason: string, setting: TieredSetting): boolean {
  return reason.toLowerCase().includes(setting.label.toLowerCase());
}

function cardOf(
  setting: TieredSetting,
  workspaceId: string,
  change?: InboxSetupAsk["change"],
  reason?: string,
) {
  const destination = destinationOf(setting, workspaceId);

  if (change !== undefined) {
    return {
      ask: {
        type: INBOX_ASK.SETUP,
        card: SETUP_CARD.CONFIRM,
        key: setting.key,
        title: setting.label,
        change,
        destination,
      },
      text: changeWords(setting, change),
    };
  }

  const card: SetupCard =
    setting.reach === SETTING_REACH.INTEGRATION ? SETUP_CARD.CONNECT : SETUP_CARD.HAND_OFF;

  const title =
    card === SETUP_CARD.CONNECT
      ? `Connect ${setting.label}`
      : (setting.handOff ?? `Add your ${setting.label}`);

  return {
    ask: { type: INBOX_ASK.SETUP, card, key: setting.key, title, destination },
    text:
      card === SETUP_CARD.CONNECT
        ? (reason ?? `${title} to use it here.`)
        : `${title} in Settings.`,
  };
}

const TITLE_ELLIPSIS = "…";

function machineCommandsQuestion(machine: string, value: SettingValue): string {
  if (value === MACHINE_COMMAND_MODE.ALWAYS) {
    return `Let agents run commands on ${machine} without asking you?`;
  }

  return value === MACHINE_COMMAND_MODE.NEVER
    ? `Stop agents running commands on ${machine}?`
    : `Ask you before agents run commands on ${machine}?`;
}

export function setupTitle(words: string): string {
  return words.length <= INBOX_BOUNDS.MAX_TITLE_CHARS
    ? words
    : `${words.slice(0, INBOX_BOUNDS.MAX_TITLE_CHARS - TITLE_ELLIPSIS.length)}${TITLE_ELLIPSIS}`;
}

export function setupCardPosted(
  call: AgentCall,
  addressee: SetupAddressee,
  ask: InboxSetupAsk,
  text: string,
  sandbox: InboxSandboxDoor,
) {
  const manager = callerAgent(call.caller);

  if (manager === undefined) return Effect.succeed(agentToolRejected(SETTINGS_REFUSAL.NO_MANAGER));

  return Effect.gen(function* () {
    const thread = yield* hostedStoreOrUnavailable(turnThreadOf(manager));

    const step = yield* hostedStoreOrUnavailable(
      workspaceStepOf(addressee.userId, manager.organizationId),
    );

    const to = writtenMention(
      { kind: MENTION_KIND.PERSON, userId: addressee.userId },
      "member",
      step,
    );

    const { fromMessage } = addressee;

    const send: ChatSend = {
      text,
      title: ask.title,
      ask,
      intent: MANAGER_CHAT_INTENT.ASK,
      to,
      ...(fromMessage === undefined ? undefined : { fromMessage }),
      ...(thread === undefined ? undefined : { thread }),
    };

    const posted = yield* sentToUser(call, send, unparsedWire(send), sandbox);

    if (posted.ask === undefined) return posted;

    return { ...posted, to, waiting: ADDRESSED_WAITING };
  });
}

function cardPosted(
  call: AgentCall,
  addressee: SetupAddressee,
  workspaceId: string,
  setting: TieredSetting,
  sandbox: InboxSandboxDoor,
  change?: InboxSetupAsk["change"],
  reason?: string,
) {
  const { ask, text } = cardOf(setting, workspaceId, change, reason);

  return setupCardPosted(call, addressee, ask, text, sandbox);
}

function connected(reach: SettingReach, setting: TieredSetting) {
  const provider = providerOf(setting);

  if (
    provider !== undefined &&
    INTEGRATION_GRANT_OF[provider] === INTEGRATION_GRANT.GITHUB_SIGN_IN
  ) {
    return Effect.map(
      githubIntegrationStatus(reach.db.userId),
      (status) => status === INTEGRATION_STATUS.CONNECTED,
    );
  }

  return Effect.map(
    hostedStoreOrUnavailable(
      readIntegrationConnections({ organizationId: reach.workspaceId, userId: reach.db.userId }),
    ),
    (rows) => {
      const accounts = rows.filter((row) => row.provider === setting.key);

      return (
        accounts.length > 0 &&
        accounts.every((row) => row.status === INTEGRATION_ROW_STATUS.CONNECTED)
      );
    },
  );
}

function changeTier(
  setting: TieredSetting,
  change: NonNullable<InboxSetupAsk["change"]>,
): SettingTier {
  if (
    setting.key === APP_SETTING_SCHEMA.workingStyle.field &&
    isWorkingStyle(change.from) &&
    isWorkingStyle(change.to)
  ) {
    return isWorkingStyleLoosening(change.from, change.to)
      ? SETTING_TIER.ASK
      : SETTING_TIER.JUST_DO;
  }

  return setting.tier;
}

const machineCommandsSet = /* @__PURE__ */ Effect.fnUntraced(function* (
  call: AgentCall,
  addressee: SetupAddressee,
  reach: SettingReach,
  setting: TieredSetting,
  value: SettingValue | undefined,
  sandbox: InboxSandboxDoor,
  named: string | undefined,
) {
  if (value === undefined || !(yield* settingAccepts(reach, setting, value))) {
    return agentToolRejected(SETTINGS_REFUSAL.NOT_TAKEN);
  }

  const machines = yield* commandsMachinesOf(reach.db);

  if (machines.length === 0) return agentToolRejected(SETTINGS_REFUSAL.NO_MACHINE);
  const [machine, ...others] = named === undefined ? machines : machinesNamed(machines, named);

  if (machine === undefined || others.length > 0) {
    return agentToolRejected(SETTINGS_REFUSAL.WHICH_MACHINE(machines));
  }

  const title = setupTitle(`${setting.label} on ${machine.shownName}`);
  const change = { from: machine.commandMode, to: value };

  if (change.from === change.to) {
    return {
      status: ACTION_RESULT_STATUS.ACCEPTED,
      already: `${title} is ${words(setting, value)}.`,
    };
  }

  return yield* setupCardPosted(
    call,
    addressee,
    {
      type: INBOX_ASK.SETUP,
      card: SETUP_CARD.CONFIRM,
      key: setting.key,
      title,
      subject: machine.id,
      change,
      destination: destinationOf(setting, reach.workspaceId),
    },
    machineCommandsQuestion(machine.shownName, value),
    sandbox,
  );
});

const planUseSet = /* @__PURE__ */ Effect.fnUntraced(function* (
  reach: SettingReach,
  setting: TieredSetting,
  value: SettingValue | undefined,
  named: string | undefined,
) {
  if (value === undefined || !(yield* settingAccepts(reach, setting, value))) {
    return agentToolRejected(SETTINGS_REFUSAL.NOT_TAKEN);
  }

  const { db, workspaceId } = reach;
  const rows = yield* hostedStoreOrUnavailable(listAccountProviderKeyRows(db.userId, workspaceId));
  const [row, ...others] = named === undefined ? rows : plansNamed(rows, named);

  if (row === undefined || others.length > 0) {
    return agentToolRejected(SETTINGS_REFUSAL.WHICH_PLAN(rows));
  }

  const title = setupTitle(planTitle(row));
  const from = row.forAgents ? PLAN_USE.ACTIVE : PLAN_USE.PAUSED;

  if (from === value) {
    return {
      status: ACTION_RESULT_STATUS.ACCEPTED,
      already: `${title} is ${words(setting, value)}.`,
    };
  }

  yield* hostedStoreOrUnavailable(
    setProviderKeyForAgents(
      db,
      workspaceId,
      row.provider,
      row.kind,
      value === PLAN_USE.ACTIVE,
      row.id,
    ),
  );

  return {
    status: ACTION_RESULT_STATUS.ACCEPTED,
    setup: {
      kind: SETUP_RESULT.DONE,
      key: setting.key,
      title,
      subject: row.id,
      change: { from, to: value },
    },
  };
});

const runSet = /* @__PURE__ */ Effect.fnUntraced(function* (
  call: AgentCall,
  addressee: SetupAddressee,
  reach: SettingReach,
  setting: TieredSetting,
  value: SettingValue | undefined,
  sandbox: InboxSandboxDoor,
  {
    machine,
    plan,
    reason,
  }: { readonly machine?: string; readonly plan?: string; readonly reason?: string },
) {
  const cant = cantReason(setting);

  if (cant !== undefined) return cantHere(setting, cant);

  if (setting.role !== undefined) {
    const { workspace } = yield* workspaceAs(reach.db, reach.workspaceId, WORKSPACE_ROLE.MEMBER);

    const refusal = workspaceRefusal(setting, workspace);

    if (refusal !== undefined) return cantHere(setting, refusal);
  }

  if (setting.tier === SETTING_TIER.CLICK_ELSEWHERE) {
    const already =
      setting.reach === SETTING_REACH.INTEGRATION && (yield* connected(reach, setting));

    if (already) {
      return { status: ACTION_RESULT_STATUS.ACCEPTED, already: `${setting.label} is connected.` };
    }

    if (reason !== undefined && !namesSetting(reason, setting)) {
      return agentToolRejected(SETTINGS_REFUSAL.UNNAMED_REASON);
    }

    const open = yield* hostedStoreOrUnavailable(
      readOpenSetupAsks(
        reach.db.userId,
        setting.key,
        reach.workspaceId,
        callerAgent(call.caller)?.id ?? null,
      ),
    );

    if (open.length > 0) {
      return {
        status: ACTION_RESULT_STATUS.ACCEPTED,
        already: `A ${setting.label} card is already open. ${WAITING}`,
      };
    }

    return yield* cardPosted(
      call,
      addressee,
      reach.workspaceId,
      setting,
      sandbox,
      undefined,
      reason,
    );
  }

  if (setting.key === SETTINGS_SEARCH_ROW.MACHINE_COMMANDS) {
    return yield* machineCommandsSet(call, addressee, reach, setting, value, sandbox, machine);
  }

  if (setting.key === SETTINGS_SEARCH_ROW.PLAN_USAGE) {
    return yield* planUseSet(reach, setting, value, plan);
  }

  if (
    value === undefined ||
    !settingWritable(setting) ||
    !(yield* settingAccepts(reach, setting, value))
  ) {
    return agentToolRejected(SETTINGS_REFUSAL.NOT_TAKEN);
  }

  const from = (yield* settingRead(reach, setting)) ?? "";

  if (from === value) {
    return {
      status: ACTION_RESULT_STATUS.ACCEPTED,
      already: `${setting.label} is ${words(setting, value)}.`,
    };
  }

  const change = { from, to: value };

  if (changeTier(setting, change) === SETTING_TIER.ASK) {
    return yield* cardPosted(call, addressee, reach.workspaceId, setting, sandbox, change);
  }

  yield* settingWrite(reach, setting, value);

  return {
    status: ACTION_RESULT_STATUS.ACCEPTED,
    setup: { kind: SETUP_RESULT.DONE, key: setting.key, title: setting.label, change },
  };
});

const planUsageAsker = (agent: Agent) =>
  Effect.map(
    hostedStoreOrUnavailable(soleAskerOf(agent)),
    Option.match({
      onNone: () => Result.fail(SETTINGS_REFUSAL.NO_SOLE_ASKER),
      onSome: (userId) => Result.succeed<SetupAddressee>({ userId }),
    }),
  );

function commandModesOf(userId: string) {
  return Effect.map(hostedStoreOrUnavailable(commandMachinesOf([userId])), (machines) =>
    machines.map(({ id, name, commandMode }) => ({ id, name, commandMode })),
  );
}

const runGet = /* @__PURE__ */ Effect.fnUntraced(function* (
  reach: SettingReach,
  setting: TieredSetting,
) {
  const value = yield* settingRead(reach, setting);
  const choices = yield* settingChoices(reach, setting);

  const machines =
    setting.key === SETTINGS_SEARCH_ROW.MACHINE_COMMANDS
      ? yield* commandModesOf(reach.db.userId)
      : undefined;

  return {
    status: ACTION_RESULT_STATUS.ACCEPTED,
    setting: {
      ...settingRow(setting),
      ...(value === undefined ? undefined : { value }),
      ...(choices === undefined ? undefined : { options: choices }),
      ...(machines === undefined ? undefined : { machines }),
    },
  };
});

const CARD_TIERS: ReadonlySet<SettingTier> = new Set([
  SETTING_TIER.ASK,
  SETTING_TIER.CLICK_ELSEWHERE,
]);

export function runSettings(call: AgentCall, input: UnparsedWireValue, sandbox: InboxSandboxDoor) {
  const read = readInput(input);
  const agent = callerAgent(call.caller);

  if (Result.isFailure(read)) return Effect.succeed(agentToolRejected(SETTINGS_REFUSAL.UNREADABLE));

  if (agent === undefined) return Effect.succeed(agentToolRejected(SETTINGS_REFUSAL.NO_MANAGER));
  const { action, key, value } = read.success;

  if (action === SETTINGS_ACTION.LIST) {
    return Effect.catch(
      Effect.map(offeredSettings(agent.userId), (offered) => ({
        status: ACTION_RESULT_STATUS.ACCEPTED,
        settings: TIERED_SETTINGS.filter(
          (setting) => reachedBy(agent, setting, action) && offered(setting),
        ).map(settingRow),
      })),
      () => Effect.succeed(agentToolRejected(SETTINGS_REFUSAL.UNAVAILABLE)),
    );
  }

  if (key === undefined) return Effect.succeed(agentToolRejected(SETTINGS_REFUSAL.NO_KEY));
  const setting = tieredSettingOf(key);

  if (setting === undefined) return Effect.succeed(agentToolRejected(SETTINGS_REFUSAL.UNKNOWN));

  if (!reachedBy(agent, setting, action)) {
    return Effect.succeed(agentToolRejected(SETTINGS_REFUSAL.CODER_KEY));
  }

  const answered = Effect.gen(function* () {
    const addressed =
      setting.key === SETTINGS_SEARCH_ROW.PLAN_USAGE
        ? yield* planUsageAsker(agent)
        : action === SETTINGS_ACTION.SET && CARD_TIERS.has(setting.tier)
          ? yield* setupAddresseeOf(agent, read.success.fromMessage, setting.role)
          : Result.succeed<SetupAddressee>({ userId: agent.userId });

    if (Result.isFailure(addressed)) return agentToolRejected(addressed.failure);
    const addressee = addressed.success;

    const reach = {
      db: yield* memberDb(addressee.userId),
      workspaceId: agent.organizationId,
    };

    const offered = yield* offeredSettings(addressee.userId);

    if (!offered(setting)) {
      return cantHere(setting, `${setting.label} is not offered to this account.`);
    }

    if (action === SETTINGS_ACTION.GET && setting.key === SETTINGS_SEARCH_ROW.PLAN_USAGE) {
      return {
        status: ACTION_RESULT_STATUS.ACCEPTED,
        setting: { ...settingRow(setting), value: yield* planUsageRead(reach) },
      };
    }

    return action === SETTINGS_ACTION.GET
      ? yield* runGet(reach, setting)
      : yield* runSet(call, addressee, reach, setting, value, sandbox, read.success);
  });

  return Effect.catch(answered, (refusal) =>
    Effect.succeed(
      refusal.error === HOSTED_API_ERROR.NOT_PERMITTED
        ? cantHere(setting, roleRefusal(setting))
        : agentToolRejected(SETTINGS_REFUSAL.UNAVAILABLE),
    ),
  );
}
