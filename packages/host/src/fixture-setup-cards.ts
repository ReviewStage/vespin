import { AGENT_STATUS } from "@repo/features/agent-wire";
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
import type { IntegrationStatusesAnswer } from "@repo/features/integration-live";
import {
  INTEGRATION_PROVIDER,
  INTEGRATION_STATUS,
  type IntegrationAccount,
} from "@repo/features/integration-wire";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { SETUP_RESULT, type SetupResult } from "@repo/features/tool-call-model";
import { MESSAGE_ROLE, type WireRecord } from "@repo/wire";
import type { AppManagerChat, AppTranscript } from "./app-state.js";

const MINUTE = 60_000;

const SETUP_TURN = "fixture-chief-of-staff-setup-turn";

const SETTINGS_TOOL = "settings";

const CHIEF_OF_STAFF_NAME = "Chief of Staff";

export const FIXTURE_SETUP_ACCOUNT = "ada@example.com";

type SetupAsk = Extract<InboxAsk, { type: typeof INBOX_ASK.SETUP }>;

interface SetupCase {
  readonly chatId: string;
  readonly n: number;
  readonly said: string;
  readonly ask: Omit<SetupAsk, "type">;
  readonly reply?: InboxReplyKind;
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
      key: "environment-sandbox",
      title: "Change Sandbox size",
      change: { from: 2, to: 8 },
    },
  },
  {
    chatId: "c0a1e203",
    n: 3,
    said: "Codex agents need your OpenAI key. Add it in Settings, so it never passes through this chat.",
    ask: {
      card: SETUP_CARD.HAND_OFF,
      key: "api-key-openai",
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
    said: "Agents in this workspace start in Ask before edits. Let them edit without asking?",
    ask: {
      card: SETUP_CARD.CONFIRM,
      key: "agentPermissionMode",
      title: "Change Default permissions",
      change: { from: "default", to: "acceptEdits" },
    },
    reply: INBOX_REPLY.APPROVED,
  },
];

const RESULTS: readonly SetupResult[] = [
  {
    kind: SETUP_RESULT.DONE,
    key: "soundWhen",
    title: "Play a sound",
    change: { from: "off", to: "always" },
  },
  {
    kind: SETUP_RESULT.CANT,
    key: "delete-account",
    title: "Delete account",
    reason: "Deleting your account is done in Settings, not from a chat.",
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

  const lines = SETUP_CASES.flatMap((each, at) => {
    const sent = askedAt(started, each.n);
    const ask = chatMessage(each.chatId, 20 + at * 2, sent, each.said, undefined);

    if (each.reply === undefined) return [ask];

    const answer = chatMessage(
      `c0a1e2${(10 + each.n).toString(16)}`,
      21 + at * 2,
      sent + MINUTE,
      "",
      reader,
      {
        inboxMessageId: fixtureId(each.n * 10 + 1),
        answers: { ask: fixtureId(each.n * 10), reply: each.reply },
      },
    );

    return [ask, answer];
  });

  return { ...intro, messages: [...[asked, opener, ...lines].toReversed(), ...intro.messages] };
}

function settingsPart(result: SetupResult, at: number): WireRecord {
  return {
    type: `tool-${SETTINGS_TOOL}`,
    toolCallId: `fixture-chief-of-staff-settings-${at}`,
    state: "output-available",
    input: { action: "set", key: result.key },
    output: { setup: { ...result } },
  };
}

export function fixtureSetupTranscript(reader: InboxPerson, started: number): AppTranscript {
  return {
    messages: [
      {
        id: "fixture-chief-of-staff-setup-ask",
        role: MESSAGE_ROLE.USER,
        parts: [{ type: "text", text: OPENER_ASK }],
        sentAt: started,
        sentBy: { kind: "member", userId: reader.userId, name: reader.name },
      },
      {
        id: SETUP_TURN,
        role: MESSAGE_ROLE.ASSISTANT,
        parts: [{ type: "step-start" }, ...RESULTS.map(settingsPart)],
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
