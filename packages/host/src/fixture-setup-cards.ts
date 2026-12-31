import { AGENT_PERMISSION_MODE } from "@repo/features/agent-approval-wire";
import { AGENT_MACHINE, AGENT_STATUS } from "@repo/features/agent-wire";
import { SCHEDULE_PRESET } from "@repo/features/automation-schedule";
import { AUTOMATION_ACTION, AUTOMATION_TRIGGER } from "@repo/features/automation-wire";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_REPLY,
  INBOX_STATUS,
  INBOX_WIRE_VERSION,
  type InboxAsk,
  type InboxItem,
  type InboxMessage,
  type InboxPerson,
  type InboxReplyKind,
  SETUP_CARD,
} from "@repo/features/inbox-wire";
import { SKILL_SETUP_KEY } from "@repo/features/installed-skill-wire";
import type { IntegrationStatusesAnswer } from "@repo/features/integration-live";
import {
  INTEGRATION_PROVIDER,
  INTEGRATION_STATUS,
  type IntegrationAccount,
} from "@repo/features/integration-wire";
import { MACHINE_COMMAND_MODE } from "@repo/features/machine-command-wire";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import { MANAGER_FACE_CHARACTER, MANAGER_FACE_COLOR } from "@repo/features/manager-face";
import { AGENT_DEFAULT_CHOICE } from "@repo/features/models-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import {
  type AutomationProposal,
  PROPOSAL_SETUP_KEY,
  SETUP_PROPOSAL_KIND,
} from "@repo/features/setup-proposal-wire";
import { SETUP_RESULT, type SetupResult } from "@repo/features/tool-call-model";
import { WORKSPACE_SETUP_KEY } from "@repo/features/workspace-setup-wire";
import { SETTINGS_PAGE, SOUND_WHEN } from "@repo/settings";
import { SETTINGS_SEARCH_ROW } from "@repo/settings/settings-anchors";
import { MESSAGE_ROLE, type WireRecord } from "@repo/wire";
import { TOOL_PART_STATE } from "@repo/wire/ui-messages";
import type { AppManagerChat, AppTranscript } from "./app-state.js";
import { said } from "./fixture-notices-agent.js";
import { FIXTURE_IDS } from "./fixture-stage.js";

const MINUTE = 60_000;

const SETUP_TURN = "fixture-chief-of-staff-setup-turn";

const SETTINGS_TOOL = "settings";

const CHIEF_OF_STAFF_NAME = "Chief of Staff";

const FIXTURE_SETUP_ACCOUNT = "dean@example.com";

type SetupAsk = Extract<InboxAsk, { type: typeof INBOX_ASK.SETUP }>;

interface SetupCase {
  readonly chatId: string;
  readonly n: number;
  readonly said: string;
  readonly ask: Omit<SetupAsk, "type">;
  readonly reply?: InboxReplyKind;
}

const DIGEST_PROPOSAL: AutomationProposal = {
  kind: SETUP_PROPOSAL_KIND.AUTOMATION,
  request: {
    repositories: ["stageinc/storefront"],
    name: "Daily PR digest",
    trigger: {
      kind: AUTOMATION_TRIGGER.SCHEDULE,
      cron: SCHEDULE_PRESET.WEEKDAYS,
      timezone: "America/New_York",
    },
    action: {
      kind: AUTOMATION_ACTION.AGENT,
      prompt:
        "Summarize the pull requests merged yesterday in stageinc/storefront, grouped by area, and name the three open ones that most need a reviewer, with who should review each. Post nothing when nothing merged.",
    },
  },
  runsOn: null,
};

const DIGEST_ASK: Omit<SetupAsk, "type"> = {
  card: SETUP_CARD.CONFIRM,
  key: PROPOSAL_SETUP_KEY.AUTOMATION,
  title: "New automation: Daily PR digest",
  detail: "Weekdays at 9:00 AM",
  change: { from: "", to: "Daily PR digest" },
  subject: "5e7c0a12-0000-4ab7-92df-00000000d1a1",
  proposal: DIGEST_PROPOSAL,
};

const RELEASE_INSTRUCTIONS =
  "You own releases: the changelog, tags, notarized desktop builds, and TestFlight. Cut a release every Tuesday from main once CI is green, and say what's in it.";

const RELEASE_ASK: Omit<SetupAsk, "type"> = {
  card: SETUP_CARD.CONFIRM,
  key: PROPOSAL_SETUP_KEY.MANAGER,
  title: "New Manager: Release Manager",
  change: { from: "", to: "Release Manager" },
  subject: "5e7c0a12-0000-4ab7-92df-00000000d1a2",
  proposal: {
    kind: SETUP_PROPOSAL_KIND.MANAGER,
    request: {
      name: "Release Manager",
      runsOn: { machine: AGENT_MACHINE.VERCEL },
      model: AGENT_DEFAULT_CHOICE.model,
      effort: AGENT_DEFAULT_CHOICE.effort,
      face: { character: MANAGER_FACE_CHARACTER.BACKPACK, color: MANAGER_FACE_COLOR.TEAL },
      instructions: RELEASE_INSTRUCTIONS,
    },
  },
};

const FUNDRAISING_ASK: Omit<SetupAsk, "type"> = {
  card: SETUP_CARD.CONFIRM,
  key: PROPOSAL_SETUP_KEY.MANAGER,
  title: "New Manager: Fundraising Manager",
  detail: "Only you and Charles Pan",
  change: { from: "", to: "Fundraising Manager" },
  subject: "5e7c0a12-0000-4ab7-92df-00000000d1a4",
  proposal: {
    kind: SETUP_PROPOSAL_KIND.MANAGER,
    request: {
      name: "Fundraising Manager",
      runsOn: { machine: AGENT_MACHINE.VERCEL },
      model: AGENT_DEFAULT_CHOICE.model,
      effort: AGENT_DEFAULT_CHOICE.effort,
      face: { character: MANAGER_FACE_CHARACTER.CAT, color: MANAGER_FACE_COLOR.PINK },
      instructions: "You own the raise: the deck, the data room, and investor replies.",
      privateTo: ["user-charles"],
    },
  },
};

function machineCommandsAsk(machine: string, subject: string): Omit<SetupAsk, "type"> {
  return {
    card: SETUP_CARD.CONFIRM,
    key: SETTINGS_SEARCH_ROW.MACHINE_COMMANDS,
    title: `Terminal commands on ${machine}`,
    subject,
    change: { from: MACHINE_COMMAND_MODE.ASK, to: MACHINE_COMMAND_MODE.ALWAYS },
  };
}

function customMcpAsk(name: string, url: string): Omit<SetupAsk, "type"> {
  return {
    card: SETUP_CARD.HAND_OFF,
    key: SETTINGS_PAGE.CONNECTED_ACCOUNTS,
    title: `Add ${name}`,
    subject: name,
    facts: [{ label: "Server", words: url }],
    proposal: { name, url },
  };
}

const SETUP_CASES: readonly SetupCase[] = [
  {
    chatId: "c0a1e201",
    n: 1,
    said: "I need Google Calendar to put the release review on everyone's calendar.",
    ask: {
      card: SETUP_CARD.CONNECT,
      key: INTEGRATION_PROVIDER.GOOGLE_CALENDAR,
      title: "Connect Google Calendar",
      detail: "Read and add events on your calendars.",
    },
  },
  {
    chatId: "c0a1e202",
    n: 2,
    said: "Bigger sandboxes cost the workspace more, so it's your call.",
    ask: {
      card: SETUP_CARD.CONFIRM,
      key: SETTINGS_SEARCH_ROW.ENVIRONMENT_SANDBOX,
      title: "Sandbox size",
      change: { from: 2, to: 8 },
    },
  },
  {
    chatId: "c0a1e203",
    n: 3,
    said: "Codex agents need your OpenAI key. Add it in Settings, so it never passes through this chat.",
    ask: {
      card: SETUP_CARD.HAND_OFF,
      key: SETTINGS_SEARCH_ROW.API_KEY_OPENAI,
      title: "Add your OpenAI key",
      detail: "Settings › Agents › OpenAI",
    },
  },
  {
    chatId: "c0a1e204",
    n: 4,
    said: `Commands for your Mac need the ${PRODUCT_NAME} app on it.`,
    ask: {
      card: SETUP_CARD.MAC,
      key: "this-mac",
      title: "Connect your Mac",
      detail: `Get the ${PRODUCT_NAME} app and sign in.`,
    },
  },
  {
    chatId: "c0a1e205",
    n: 5,
    said: "I need Gmail to watch your inbox for the release list.",
    ask: {
      card: SETUP_CARD.CONNECT,
      key: INTEGRATION_PROVIDER.GMAIL,
      title: "Connect Gmail",
      detail: "Read and label your mail.",
    },
    reply: INBOX_REPLY.DONE,
  },
  {
    chatId: "c0a1e206",
    n: 6,
    said: "Linear would let me file the release's issues for you.",
    ask: {
      card: SETUP_CARD.CONNECT,
      key: INTEGRATION_PROVIDER.LINEAR,
      title: "Connect Linear",
      detail: "Read and file issues.",
    },
    reply: INBOX_REPLY.DECLINED,
  },
  {
    chatId: "c0a1e207",
    n: 7,
    said: "Notion would let me keep the release notes page current.",
    ask: {
      card: SETUP_CARD.CONNECT,
      key: INTEGRATION_PROVIDER.NOTION,
      title: "Connect Notion",
      detail: "Read and edit your pages.",
    },
    reply: INBOX_REPLY.DONE,
  },
  {
    chatId: "c0a1e208",
    n: 8,
    said: "Agents you start ask for approval before each step. Let them approve for you?",
    ask: {
      card: SETUP_CARD.CONFIRM,
      key: "agentPermissionMode",
      title: "Default permissions",
      change: { from: AGENT_PERMISSION_MODE.ASK, to: AGENT_PERMISSION_MODE.AUTO },
    },
    reply: INBOX_REPLY.APPROVED,
  },
  {
    chatId: "c0a1e211",
    n: 9,
    said: "These five skills write and check releases the way your team does. Install them for your agents?",
    ask: {
      card: SETUP_CARD.CONFIRM,
      key: SKILL_SETUP_KEY.INSTALL_PERSONAL,
      title: "release-notes, changelog-voice, test-plan, screenshot-diff, triage-labels",
      detail: "For you at 4f2c9d1, from stageinc/skills",
      change: {
        from: "",
        to: "npx skills add https://github.com/stageinc/skills/tree/4f2c9d1e8b7a6c5d4e3f2a1b0c9d8e7f6a5b4c3d --skill release-notes --skill changelog-voice --skill test-plan --skill screenshot-diff --skill triage-labels",
      },
    },
  },
  {
    chatId: "c0a1e212",
    n: 10,
    said: "pr-style is superseded by the workspace's own review skill. Remove it?",
    ask: {
      card: SETUP_CARD.CONFIRM,
      key: SKILL_SETUP_KEY.REMOVE,
      title: "pr-style",
      detail: "Installed for you from stageinc/skills/pr-style",
      change: { from: "8d0f3b52-6a1e-4c7d-9b2a-5e4f3c2d1b0a", to: "" },
    },
    reply: INBOX_REPLY.APPROVED,
  },
  {
    chatId: "c0a1e20b",
    n: 11,
    said: "Remove Charles Pan from the workspace?",
    ask: {
      card: SETUP_CARD.CONFIRM,
      key: WORKSPACE_SETUP_KEY.MEMBER_REMOVE,
      title: "Charles Pan",
      detail: "They lose the workspace at once; coming back takes a new invitation.",
      change: { from: "member", to: "removed" },
      subject: "user-charles",
    },
  },
  {
    chatId: "c0a1e213",
    n: 13,
    said: "These three keep your changelog, test plans and upgrade notes. Install them for your agents?",
    ask: {
      card: SETUP_CARD.CONFIRM,
      key: SKILL_SETUP_KEY.INSTALL_PERSONAL,
      title: "changelog, test-plan, migration-guide",
      detail: "For you at 4f2c9d1, from stageinc/skills",
      change: {
        from: "",
        to: "npx skills add https://github.com/stageinc/skills/tree/4f2c9d1e8b7a6c5d4e3f2a1b0c9d8e7f6a5b4c3d --skill changelog --skill test-plan --skill migration-guide",
      },
    },
    reply: INBOX_REPLY.APPROVED,
  },
  {
    chatId: "c0a1e214",
    n: 14,
    said: "I can post a digest each weekday morning of what merged and which pull requests still need a reviewer.",
    ask: DIGEST_ASK,
  },
  {
    chatId: "c0a1e215",
    n: 15,
    said: "Releases keep slipping because nobody owns them. A Release Manager could own the changelog, tags, and TestFlight.",
    ask: RELEASE_ASK,
  },
  {
    chatId: "c0a1e216",
    n: 16,
    said: "A weekly digest of stale branches could keep the repository tidy.",
    ask: {
      ...DIGEST_ASK,
      title: "New automation: Stale branch sweep",
      subject: "5e7c0a12-0000-4ab7-92df-00000000d1a3",
      proposal: {
        ...DIGEST_PROPOSAL,
        request: { ...DIGEST_PROPOSAL.request, name: "Stale branch sweep" },
      },
    },
    reply: INBOX_REPLY.DONE,
  },
  {
    chatId: "c0a1e217",
    n: 17,
    said: "A Release manager could own the changelog, tags, and TestFlight.",
    ask: {
      ...RELEASE_ASK,
      title: "New Manager: Release manager",
      change: { from: "", to: "Release manager" },
      subject: FIXTURE_IDS.MANAGER,
      proposal: {
        kind: SETUP_PROPOSAL_KIND.MANAGER,
        request: {
          name: "Release manager",
          runsOn: { machine: AGENT_MACHINE.VERCEL },
          model: AGENT_DEFAULT_CHOICE.model,
          effort: AGENT_DEFAULT_CHOICE.effort,
        },
      },
    },
    reply: INBOX_REPLY.APPROVED,
  },
  {
    chatId: "c0a1e218",
    n: 18,
    said: "The raise needs one place for the deck, the data room, and investor replies. A Fundraising Manager could own it.",
    ask: FUNDRAISING_ASK,
  },
  {
    chatId: "c0a1e219",
    n: 19,
    said: "Let agents run commands on Mac Studio without asking you?",
    ask: machineCommandsAsk("Mac Studio", "5e7c0a12-0000-4ab7-92df-00000000d1a5"),
  },
  {
    chatId: "c0a1e21a",
    n: 20,
    said: "Let agents run commands on MacBook Pro without asking you?",
    ask: machineCommandsAsk("MacBook Pro", "5e7c0a12-0000-4ab7-92df-00000000d1a6"),
    reply: INBOX_REPLY.APPROVED,
  },
  {
    chatId: "c0a1e21b",
    n: 21,
    said: "Your release tracker has an MCP server. Add it and I can file the release's issues there.",
    ask: customMcpAsk("release-tracker", "https://tracker.example.com/mcp"),
  },
  {
    chatId: "c0a1e21c",
    n: 22,
    said: "staging-tools would let me check the staging build before each release.",
    ask: customMcpAsk("staging-tools", "https://tools.example.net/mcp"),
    reply: INBOX_REPLY.DONE,
  },
  {
    chatId: "c0a1e21d",
    n: 23,
    said: "team-wiki would let me read the release checklist.",
    ask: customMcpAsk("team-wiki", "https://mcp.example.org/mcp"),
    reply: INBOX_REPLY.DONE,
  },
  {
    chatId: "c0a1e21e",
    n: 24,
    said: "status-page would let me post an incident when a release goes wrong.",
    ask: customMcpAsk("status-page", "https://status.example.com/mcp"),
    reply: INBOX_REPLY.DECLINED,
  },
];

const RESULTS: readonly SetupResult[] = [
  {
    kind: SETUP_RESULT.DONE,
    key: "soundWhen",
    title: "Sounds",
    change: { from: SOUND_WHEN.OFF, to: SOUND_WHEN.ALWAYS },
  },
  {
    kind: SETUP_RESULT.CANT,
    key: SETTINGS_SEARCH_ROW.DELETE_ACCOUNT,
    title: "Delete account",
    reason: "Deleting your account is done in Settings, not from a chat.",
  },
];

const WORKSPACE_SETUP_TOOL = "workspace_setup";

const WORKSPACE_RESULTS: readonly SetupResult[] = [
  {
    kind: SETUP_RESULT.DONE,
    key: WORKSPACE_SETUP_KEY.REPOSITORY_PIN,
    title: "stageinc/storefront",
    subject: "stageinc/storefront",
    change: { from: "not pinned", to: "pinned" },
  },
  {
    kind: SETUP_RESULT.DONE,
    key: WORKSPACE_SETUP_KEY.SLACK_CHANNEL,
    title: "#deploys",
    subject: "C0DEPLOYS",
    change: { from: "not joined", to: "joined" },
  },
];

function fixtureId(n: number): string {
  return `5e7c0a12-6d9f-4ab7-92df-${n.toString(16).padStart(12, "0")}`;
}

function chatMessage(
  id: string,
  seq: number,
  at: number,
  text: string,
  person: InboxPerson | undefined,
  extra: Partial<ManagerChatLiveMessage> = {},
): ManagerChatLiveMessage {
  return {
    id,
    clientKey: `fixture-chief-of-staff-setup-${id}`,
    seq,
    authorKind: person === undefined ? MANAGER_CHAT_AUTHOR.AGENT : MANAGER_CHAT_AUTHOR.PERSON,
    authorUserId: person?.userId ?? null,
    authorName: person?.name ?? CHIEF_OF_STAFF_NAME,
    text,
    attachments: [],
    threadRoot: null,
    broadcast: false,
    turnId: person === undefined ? SETUP_TURN : null,
    lineId: null,
    createdAt: at,
    editedAt: null,
    ...extra,
  };
}

function askedAt(started: number, n: number): number {
  return started + n * 2 * MINUTE;
}

function setupItem(
  agentId: string,
  reader: InboxPerson,
  started: number,
  each: SetupCase,
): InboxItem {
  const at = askedAt(started, each.n);
  const askId = fixtureId(each.n * 10);
  const status = each.reply === undefined ? INBOX_ASK_STATUS.OPEN : INBOX_ASK_STATUS.ANSWERED;

  const asked: InboxMessage = {
    id: askId,
    author: INBOX_MESSAGE_AUTHOR.AGENT,
    text: each.said,
    ask: { type: INBOX_ASK.SETUP, ...each.ask, status },
    createdAt: at,
  };

  const answered: readonly InboxMessage[] =
    each.reply === undefined
      ? []
      : [
          {
            id: fixtureId(each.n * 10 + 1),
            author: INBOX_MESSAGE_AUTHOR.MEMBER,
            member: reader,
            text: "",
            answers: { ask: askId, reply: each.reply },
            createdAt: at + MINUTE,
          },
        ];

  const thread = [asked, ...answered];
  const settledAt = answered[0]?.createdAt;

  return {
    id: fixtureId(each.n),
    agentId,
    key: each.chatId,
    revision: thread.length,
    version: INBOX_WIRE_VERSION,
    title: each.ask.title,
    needsReply: each.reply === undefined,
    status: each.reply === undefined ? INBOX_STATUS.OPEN : INBOX_STATUS.ANSWERED,
    startedBy: reader,
    waitsOn: reader,
    thread,
    postedAt: at,
    updatedAt: thread.at(-1)?.createdAt ?? at,
    ...(settledAt === undefined ? undefined : { answeredBy: reader, settledAt }),
  };
}

export function fixtureSetupItems(
  agentId: string,
  reader: InboxPerson,
  started: number,
): readonly InboxItem[] {
  return SETUP_CASES.map((each) => setupItem(agentId, reader, started, each));
}

const OPENER_ID = "c0a1e200";

const OPENER_ASK =
  "Set up what the release needs: my calendar, my mail, and the agents' sandboxes.";

export function fixtureSetupChat(
  intro: AppManagerChat,
  reader: InboxPerson,
  started: number,
): AppManagerChat {
  const asked = chatMessage(OPENER_ID, 10, started, OPENER_ASK, reader);

  const opener = chatMessage(
    "c0a1e209",
    11,
    started + MINUTE,
    "Turned on a sound for when something needs you. Deleting your account stays in Settings.",
    undefined,
  );

  const lines = SETUP_CASES.map((each, at) =>
    chatMessage(each.chatId, 20 + at, askedAt(started, each.n), each.said, undefined),
  );

  return { ...intro, messages: [...[asked, opener, ...lines].toReversed(), ...intro.messages] };
}

function workspaceSetupPart(result: SetupResult, at: number): WireRecord {
  return {
    type: `tool-${WORKSPACE_SETUP_TOOL}`,
    toolCallId: `fixture-chief-of-staff-workspace-setup-${at}`,
    state: TOOL_PART_STATE.OUTPUT_AVAILABLE,
    input: { action: "add", subject: result.key },
    output: { setup: { ...result } },
  };
}

function settingsPart(result: SetupResult, at: number): WireRecord {
  return {
    type: `tool-${SETTINGS_TOOL}`,
    toolCallId: `fixture-chief-of-staff-settings-${at}`,
    state: TOOL_PART_STATE.OUTPUT_AVAILABLE,
    input: { action: "set", key: result.key },
    output: { setup: { ...result } },
  };
}

export function fixtureSetupTranscript(reader: InboxPerson, started: number): AppTranscript {
  return {
    messages: [
      said("fixture-chief-of-staff-setup-ask", started, OPENER_ASK, reader),
      {
        id: SETUP_TURN,
        role: MESSAGE_ROLE.ASSISTANT,
        parts: [
          { type: "step-start" },
          ...RESULTS.map(settingsPart),
          ...WORKSPACE_RESULTS.map(workspaceSetupPart),
        ],
        startedAt: started + MINUTE,
        finishedAt: started + 20 * MINUTE,
      },
    ],
    cursor: "1:0",
    word: {
      status: AGENT_STATUS.COMPLETED,
      runStartedAt: started,
      title: CHIEF_OF_STAFF_NAME,
      caughtUp: true,
    },
    pages: 1,
  };
}

const SETUP_ACCOUNTS: readonly IntegrationAccount[] = [
  {
    provider: INTEGRATION_PROVIDER.GMAIL,
    connection: INTEGRATION_PROVIDER.GMAIL,
    label: FIXTURE_SETUP_ACCOUNT,
    status: INTEGRATION_STATUS.CONNECTED,
  },
];

export function fixtureSetupIntegrations(
  held: IntegrationStatusesAnswer,
): IntegrationStatusesAnswer {
  return {
    ...held,
    integrations: {
      ...held.integrations,
      [INTEGRATION_PROVIDER.GMAIL]: INTEGRATION_STATUS.CONNECTED,
    },
    accounts: [...SETUP_ACCOUNTS, ...(held.accounts ?? [])],
  };
}
