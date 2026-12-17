import type { IntegrationStatusesAnswer } from "@repo/features/integration-live";
import { INTEGRATION_STATUS, type IntegrationStatus } from "@repo/features/integration-wire";
import {
  MANAGER_CHAT_AUTHOR,
  type ManagerChatEditPress,
  type ManagerChatLiveMessage,
  type ManagerChatPinPress,
  type ManagerChatReactionPress,
  withEditPress,
  withPinPress,
  withReactionPress,
} from "@repo/features/manager-chat-live";
import { Record as EffectRecord } from "effect";
import type { AppManagerChat } from "./app-state.js";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

export const DEMO_REPLY_AFTER_MS = 1_400;

interface DemoPerson {
  readonly userId: string;
  readonly name: string;
}

interface DemoSpeaker {
  readonly id: string;
  readonly name: string;
}

export interface DemoStory {
  readonly landed: number;
  readonly person: DemoPerson;
  readonly chief: DemoSpeaker;
  readonly links: {
    readonly invitesTask: string;
    readonly pullRequest: string;
    readonly inbox: string;
    readonly roundingAgent: string;
    readonly releaseManager: string;
  };
}

interface DemoLine {
  readonly id: string;
  readonly ago: number;
  readonly by: typeof MANAGER_CHAT_AUTHOR.AGENT | typeof MANAGER_CHAT_AUTHOR.PERSON;
  readonly text: string;
  readonly threadRoot?: string;
}

const DEMO_ROOT = {
  ASKED: "demo-asked",
  STARTED: "demo-started",
  WAITING: "demo-waiting",
  ROUNDING: "demo-rounding",
} as const;

function storyLines({ links }: DemoStory): readonly DemoLine[] {
  return [
    {
      id: DEMO_ROOT.ASKED,
      ago: 3 * HOUR,
      by: MANAGER_CHAT_AUTHOR.PERSON,
      text: "Get teammate invitations ready to ship this week, and keep the ledger rounding fix moving.",
    },
    {
      id: DEMO_ROOT.STARTED,
      ago: 3 * HOUR - 2 * MINUTE,
      by: MANAGER_CHAT_AUTHOR.AGENT,
      text: `On it. I handed ${links.invitesTask} to the ${links.releaseManager}, which split it and started agents in parallel: the invite API, the invite email, and the accept page.`,
    },
    {
      id: "demo-started-pr",
      ago: 95 * MINUTE,
      by: MANAGER_CHAT_AUTHOR.AGENT,
      text: `The invite API agent opened ${links.pullRequest}. Its checks pass, and it touches 14 files.`,
      threadRoot: DEMO_ROOT.STARTED,
    },
    {
      id: "demo-started-review",
      ago: 90 * MINUTE,
      by: MANAGER_CHAT_AUTHOR.PERSON,
      text: "Nice. Tell me when it's ready for my review.",
      threadRoot: DEMO_ROOT.STARTED,
    },
    {
      id: "demo-started-ready",
      ago: 20 * MINUTE,
      by: MANAGER_CHAT_AUTHOR.AGENT,
      text: "It's ready. The diff is in the pull request's Files tab whenever you want it.",
      threadRoot: DEMO_ROOT.STARTED,
    },
    {
      id: DEMO_ROOT.WAITING,
      ago: 14 * MINUTE,
      by: MANAGER_CHAT_AUTHOR.AGENT,
      text: `${links.pullRequest} is ready for your review. One call also waits on you in ${links.inbox}: who can withdraw an invite. Everything else keeps moving without you.`,
    },
    {
      id: DEMO_ROOT.ROUNDING,
      ago: 6 * MINUTE,
      by: MANAGER_CHAT_AUTHOR.AGENT,
      text: `Ledger rounding: ${links.roundingAgent} found the flake, a float sum in \`totals.ts\`, and is writing the fix now.`,
    },
    {
      id: "demo-rounding-thanks",
      ago: 4 * MINUTE,
      by: MANAGER_CHAT_AUTHOR.PERSON,
      text: "Good catch. Keep the old totals in the test so it can't come back.",
      threadRoot: DEMO_ROOT.ROUNDING,
    },
  ];
}

const DEMO_REPLY = {
  REVIEW: "review",
  INBOX: "inbox",
  PARALLEL: "parallel",
  ACCOUNT: "account",
  GENERAL: "general",
} as const;

type DemoReply = (typeof DEMO_REPLY)[keyof typeof DEMO_REPLY];

function replyWords({ links }: DemoStory): Readonly<Record<DemoReply, string>> {
  return {
    [DEMO_REPLY.REVIEW]: `${links.pullRequest} is ready for your review, and its checks pass. Open it to read the diff file by file.`,
    [DEMO_REPLY.INBOX]: `${links.inbox} holds only what needs you. Right now that's who can withdraw an invite: pick an option and the agent carries on.`,
    [DEMO_REPLY.PARALLEL]: `The ${links.releaseManager} has five agents working at once on the release backlog. Its Overview tab shows them side by side, with their pull requests.`,
    [DEMO_REPLY.ACCOUNT]:
      "Want me on your own repositories? Sign in with GitHub, or download the Mac app, and I'll set up your first Managers.",
    [DEMO_REPLY.GENERAL]:
      "In your own workspace I'd turn that into a task, hand it to the right Manager, and start agents on it in parallel. You'd hear from me only when something needs your call. This is a demo, so nothing actually runs.",
  };
}

const REPLY_CUES: readonly { readonly reply: DemoReply; readonly cue: RegExp }[] = [
  { reply: DEMO_REPLY.REVIEW, cue: /\b(?:pr|pull|review|diff|merge|#128)\b/iu },
  { reply: DEMO_REPLY.INBOX, cue: /\b(?:inbox|decide|decision|ask|withdraw)\b/iu },
  { reply: DEMO_REPLY.PARALLEL, cue: /\b(?:agents?|parallel|tasks?|status|progress)\b/iu },
  {
    reply: DEMO_REPLY.ACCOUNT,
    cue: /\b(?:sign|signup|install|download|price|pricing|cost|repo)\b/iu,
  },
];

function demoReplyTo(story: DemoStory, text: string): string {
  const reply = REPLY_CUES.find(({ cue }) => cue.test(text))?.reply ?? DEMO_REPLY.GENERAL;

  return replyWords(story)[reply];
}

const MANAGER_REPLY =
  "In your own workspace I'd take that on with my agents and come back here when something needs your call. This is a demo, so nothing actually runs.";

interface DemoExchange {
  readonly agentId: string;
  readonly clientKey: string;
  readonly text: string;
  readonly threadRoot: string | null;
  readonly sentAt: number;
  readonly replied: boolean;
}

let exchanges: readonly DemoExchange[] = [];

export function demoChatSent(
  sent: {
    readonly agentId: string;
    readonly clientKey: string;
    readonly text: string;
    readonly threadRoot?: string;
  },
  at: number,
): void {
  if (exchanges.some((each) => each.clientKey === sent.clientKey)) return;

  exchanges = [
    ...exchanges,
    {
      agentId: sent.agentId,
      clientKey: sent.clientKey,
      text: sent.text,
      threadRoot: sent.threadRoot ?? null,
      sentAt: at,
      replied: false,
    },
  ];
}

export function demoReplyLands(clientKey: string): void {
  exchanges = exchanges.map((each) =>
    each.clientKey === clientKey ? { ...each, replied: true } : each,
  );
}

const DEMO_PRESS = {
  REACTION: "reaction",
  PIN: "pin",
  EDIT: "edit",
} as const;

type DemoPress =
  | {
      readonly kind: typeof DEMO_PRESS.REACTION;
      readonly agentId: string;
      readonly press: ManagerChatReactionPress;
    }
  | {
      readonly kind: typeof DEMO_PRESS.PIN;
      readonly agentId: string;
      readonly press: ManagerChatPinPress;
    }
  | {
      readonly kind: typeof DEMO_PRESS.EDIT;
      readonly agentId: string;
      readonly press: ManagerChatEditPress;
    };

let presses: readonly DemoPress[] = [];

export function demoReacted(agentId: string, press: ManagerChatReactionPress): void {
  presses = [...presses, { kind: DEMO_PRESS.REACTION, agentId, press }];
}

export function demoPinned(agentId: string, press: ManagerChatPinPress): void {
  presses = [...presses, { kind: DEMO_PRESS.PIN, agentId, press }];
}

export function demoEdited(agentId: string, press: ManagerChatEditPress): void {
  presses = [...presses, { kind: DEMO_PRESS.EDIT, agentId, press }];
}

function pressed(
  messages: readonly ManagerChatLiveMessage[],
  each: DemoPress,
): readonly ManagerChatLiveMessage[] {
  switch (each.kind) {
    case DEMO_PRESS.REACTION:
      return withReactionPress(messages, each.press);
    case DEMO_PRESS.PIN:
      return withPinPress(messages, each.press);
    case DEMO_PRESS.EDIT:
      return withEditPress(messages, each.press);
  }
}

export function demoChatAgents(): ReadonlySet<string> {
  return new Set([...exchanges, ...presses].map((each) => each.agentId));
}

function message(
  person: DemoPerson,
  speaker: DemoSpeaker,
  line: { readonly id: string; readonly seq: number; readonly at: number } & Pick<
    DemoLine,
    "by" | "text"
  > & { readonly threadRoot: string | null },
): ManagerChatLiveMessage {
  const byPerson = line.by === MANAGER_CHAT_AUTHOR.PERSON;

  return {
    id: line.id,
    clientKey: line.id,
    seq: line.seq,
    authorKind: line.by,
    authorUserId: byPerson ? person.userId : null,
    authorName: byPerson ? person.name : speaker.name,
    text: line.text,
    attachments: [],
    threadRoot: line.threadRoot,
    broadcast: false,
    turnId: null,
    lineId: null,
    createdAt: line.at,
    editedAt: null,
  };
}

function exchangeMessages(
  story: DemoStory,
  speaker: DemoSpeaker,
  exchange: DemoExchange,
  seq: number,
): readonly ManagerChatLiveMessage[] {
  const sent = message(story.person, speaker, {
    id: exchange.clientKey,
    seq,
    at: exchange.sentAt,
    by: MANAGER_CHAT_AUTHOR.PERSON,
    text: exchange.text,
    threadRoot: exchange.threadRoot,
  });

  if (!exchange.replied) return [sent];

  return [
    sent,
    message(story.person, speaker, {
      id: `${exchange.clientKey}-reply`,
      seq: seq + 1,
      at: exchange.sentAt + DEMO_REPLY_AFTER_MS,
      by: MANAGER_CHAT_AUTHOR.AGENT,
      text: speaker.id === story.chief.id ? demoReplyTo(story, exchange.text) : MANAGER_REPLY,
      threadRoot: exchange.threadRoot,
    }),
  ];
}

export function demoManagerChat(
  story: DemoStory,
  speaker: DemoSpeaker,
  chat: AppManagerChat,
): AppManagerChat {
  const after = Math.max(0, ...chat.messages.map((each) => each.seq));

  const said = exchanges
    .filter((exchange) => exchange.agentId === speaker.id)
    .flatMap((exchange, index) =>
      exchangeMessages(story, speaker, exchange, after + 1 + index * 2),
    );

  return {
    ...chat,
    messages: presses
      .filter((each) => each.agentId === speaker.id)
      .reduce(pressed, [...said.toReversed(), ...chat.messages]),
  };
}

export function demoChiefChat(story: DemoStory): AppManagerChat {
  const told = storyLines(story).map((line, index) =>
    message(story.person, story.chief, {
      id: line.id,
      seq: index + 1,
      at: story.landed - line.ago,
      by: line.by,
      text: line.text,
      threadRoot: line.threadRoot ?? null,
    }),
  );

  return demoManagerChat(story, story.chief, { messages: told.toReversed() });
}

function settled(status: IntegrationStatus): IntegrationStatus {
  return status === INTEGRATION_STATUS.EXPIRED ? INTEGRATION_STATUS.CONNECTED : status;
}

export function demoIntegrations(answer: IntegrationStatusesAnswer): IntegrationStatusesAnswer {
  return {
    ...answer,
    integrations: EffectRecord.map(answer.integrations, settled),
    ...(answer.accounts === undefined
      ? undefined
      : {
          accounts: answer.accounts.map((account) => ({
            ...account,
            status: settled(account.status),
          })),
        }),
  };
}
