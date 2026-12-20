import type { AgentChatSendParams } from "@repo/features/agent-view";
import { SITE_DOWNLOAD_PATH } from "@repo/features/desktop-download";
import type { IntegrationStatusesAnswer } from "@repo/features/integration-live";
import { INTEGRATION_STATUS, type IntegrationStatus } from "@repo/features/integration-wire";
import { LINK_ORIGIN, PANEL_PATH } from "@repo/features/link-home";
import {
  MANAGER_CHAT_AUTHOR,
  type ManagerChatAttachment,
  type ManagerChatEditPress,
  type ManagerChatLiveMessage,
  type ManagerChatPinPress,
  type ManagerChatReactionPress,
  type ManagerChatThreadSummary,
  sendingChatAttachments,
  withEditPress,
  withPinPress,
  withReactionPress,
} from "@repo/features/manager-chat-live";
import { Record as EffectRecord } from "effect";
import type { AppManagerChat } from "./app-state.js";
import {
  type DemoRunMoment,
  demoRunKickoff,
  demoRunLines,
  demoRunMoment,
  demoRunReply,
} from "./fixture-demo-run.js";

const MINUTE = 60_000;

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
    readonly invitesAgent: string;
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

function storyLines({ links }: DemoStory): readonly DemoLine[] {
  return [
    {
      id: "demo-welcome",
      ago: 2 * MINUTE,
      by: MANAGER_CHAT_AUTHOR.AGENT,
      text: `Morning, Ada. The ${links.releaseManager} has a team of agents clearing the release backlog, and ${links.inbox} holds the few decisions they need from you.`,
    },
  ];
}

export const DEMO_ONLY_REPLY = `This is just a demo, so I can't respond here. [Continue in web](${LINK_ORIGIN}${PANEL_PATH}) / [Download for Mac](${LINK_ORIGIN}${SITE_DOWNLOAD_PATH})`;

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
    [DEMO_REPLY.REVIEW]: `${links.pullRequest} is open, and its tests wait on one rule: who may withdraw a pending invite. Pick the invitations starter to watch an agent finish it.`,
    [DEMO_REPLY.INBOX]: `${links.inbox} holds only what needs you: the decisions and reviews your agents can't settle alone. Start the invitations run and you'll see one land there within seconds.`,
    [DEMO_REPLY.PARALLEL]: `The ${links.releaseManager} has several agents working at once on the release backlog. Its Overview tab shows them side by side, with their pull requests.`,
    [DEMO_REPLY.ACCOUNT]:
      "Want me on your own repositories? Sign in with GitHub, or download the Mac app, and I'll set up your first Managers.",
    [DEMO_REPLY.GENERAL]: DEMO_ONLY_REPLY,
  };
}

const REPLY_CUES: readonly { readonly reply: DemoReply; readonly cue: RegExp }[] = [
  { reply: DEMO_REPLY.REVIEW, cue: /\b(?:pr|pull|review|diff|merge|#128)\b/iu },
  { reply: DEMO_REPLY.INBOX, cue: /\b(?:inbox|decide|decision|ask|withdraw|needs?|waiting)\b/iu },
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

interface DemoExchange {
  readonly agentId: string;
  readonly clientKey: string;
  readonly text: string;
  readonly attachments: readonly ManagerChatAttachment[];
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
    readonly attachments?: AgentChatSendParams["attachments"];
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
      attachments: sendingChatAttachments(sent.attachments),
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

export function demoManagerOpening(
  story: DemoStory,
  speaker: DemoSpeaker,
  lines: readonly Pick<DemoLine, "ago" | "by" | "text">[],
): AppManagerChat {
  return {
    messages: lines
      .map((line) => ({ ...line, at: story.landed - line.ago }))
      .toSorted((one, other) => one.at - other.at)
      .map((line, index) =>
        message(story.person, speaker, {
          id: `demo-opening-${speaker.id}-${String(index + 1)}`,
          seq: index + 1,
          at: line.at,
          by: line.by,
          text: line.text,
          threadRoot: null,
        }),
      )
      .toReversed(),
  };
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
  > & {
      readonly threadRoot: string | null;
      readonly attachments?: readonly ManagerChatAttachment[];
    },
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
    attachments: line.attachments ?? [],
    threadRoot: line.threadRoot,
    broadcast: false,
    turnId: null,
    lineId: null,
    createdAt: line.at,
    editedAt: null,
  };
}

interface ChatLine {
  readonly id: string;
  readonly at: number;
  readonly by: DemoLine["by"];
  readonly text: string;
  readonly threadRoot: string | null;
  readonly attachments?: readonly ManagerChatAttachment[];
}

function replyOf(story: DemoStory, speaker: DemoSpeaker, exchange: DemoExchange): string {
  if (speaker.id !== story.chief.id) return DEMO_ONLY_REPLY;

  if (exchange.clientKey === demoRunKickoff()) {
    return demoRunReply({ invites: story.links.invitesAgent, rounding: story.links.roundingAgent });
  }

  return demoReplyTo(story, exchange.text);
}

function exchangeLines(
  story: DemoStory,
  speaker: DemoSpeaker,
  exchange: DemoExchange,
): readonly ChatLine[] {
  const sent = {
    id: exchange.clientKey,
    at: exchange.sentAt,
    by: MANAGER_CHAT_AUTHOR.PERSON,
    text: exchange.text,
    threadRoot: exchange.threadRoot,
    attachments: exchange.attachments,
  };

  if (!exchange.replied) return [sent];

  return [
    sent,
    {
      id: `${exchange.clientKey}-reply`,
      at: exchange.sentAt + DEMO_REPLY_AFTER_MS,
      by: MANAGER_CHAT_AUTHOR.AGENT,
      text: replyOf(story, speaker, exchange),
      threadRoot: exchange.threadRoot ?? exchange.clientKey,
    },
  ];
}

function summaryOf(replies: readonly ManagerChatLiveMessage[]): ManagerChatThreadSummary {
  const [first] = replies.toSorted((one, other) => one.createdAt - other.createdAt);

  return {
    count: replies.length,
    lastAt: Math.max(...replies.map((reply) => reply.createdAt)),
    repliers:
      first === undefined
        ? []
        : [{ kind: MANAGER_CHAT_AUTHOR.AGENT, name: first.authorName, firstAt: first.createdAt }],
    asked: [],
  };
}

function threaded(messages: readonly ManagerChatLiveMessage[]): readonly ManagerChatLiveMessage[] {
  const roots = new Set(exchanges.map((exchange) => exchange.clientKey));

  return messages.map((message) => {
    if (message.threadRoot !== null || !roots.has(message.id)) return message;
    const replies = messages.filter((each) => each.threadRoot === message.id);

    return replies.length === 0 ? message : { ...message, thread: summaryOf(replies) };
  });
}

function pressedFor(
  agentId: string,
  messages: readonly ManagerChatLiveMessage[],
): readonly ManagerChatLiveMessage[] {
  return presses.filter((each) => each.agentId === agentId).reduce(pressed, messages);
}

export function demoManagerChat(
  story: DemoStory,
  speaker: DemoSpeaker,
  chat: AppManagerChat,
): AppManagerChat {
  const after = Math.max(0, ...chat.messages.map((each) => each.seq));

  const said = exchanges
    .filter((exchange) => exchange.agentId === speaker.id)
    .flatMap((exchange) => exchangeLines(story, speaker, exchange))
    .map((line, index) => message(story.person, speaker, { ...line, seq: after + 1 + index }));

  return {
    ...chat,
    messages: pressedFor(speaker.id, threaded([...said.toReversed(), ...chat.messages])),
  };
}

let chiefHeld:
  | {
      readonly moment: DemoRunMoment | undefined;
      readonly exchanges: readonly DemoExchange[];
      readonly presses: readonly DemoPress[];
      readonly chat: AppManagerChat;
    }
  | undefined;

export function demoChiefChat(story: DemoStory, now: number): AppManagerChat {
  const moment = demoRunMoment(now);

  const kept = chiefHeld;

  if (
    kept !== undefined &&
    kept.moment === moment &&
    kept.exchanges === exchanges &&
    kept.presses === presses
  ) {
    return kept.chat;
  }

  const { chief, links } = story;

  const told = storyLines(story).map((line) => ({
    id: line.id,
    at: story.landed - line.ago,
    by: line.by,
    text: line.text,
    threadRoot: line.threadRoot ?? null,
  }));

  const ran = demoRunLines(moment, {
    pullRequest: links.pullRequest,
    inbox: links.inbox,
    invites: links.invitesAgent,
    rounding: links.roundingAgent,
  }).map((line) => ({
    ...line,
    by: MANAGER_CHAT_AUTHOR.AGENT,
    threadRoot: demoRunKickoff() ?? null,
  }));

  const said = exchanges
    .filter((exchange) => exchange.agentId === chief.id)
    .flatMap((exchange) => exchangeLines(story, chief, exchange));

  const messages = [...told, ...ran, ...said]
    .toSorted((a, b) => a.at - b.at)
    .map((line, index) => message(story.person, chief, { ...line, seq: index + 1 }));

  const chat = { messages: pressedFor(chief.id, threaded(messages.toReversed())) };
  chiefHeld = { moment, exchanges, presses, chat };

  return chat;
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
