import { MESSAGE_ROLE } from "@repo/wire";
import { AGENT_SENDER, type AgentTranscriptMessage } from "./agent-wire.js";
import { commentLineOf, slackLineOf } from "./transcript-lines.js";
import { opensTurn, spokenLineOf } from "./voice-call-lines.js";
import { andList, countWords, type Noun } from "./words.js";

export const REWIND_ACTION = {
  EDIT: "edit",
  REVERT: "revert",
} as const;

export type RewindAction = (typeof REWIND_ACTION)[keyof typeof REWIND_ACTION];

export const REWIND_WORDS = {
  EDIT: "Edit",
  REVERT: "Rewind conversation to here",
} as const;

const MESSAGE: Noun = { one: "message", many: "messages" };

export const RESTORE_FILES_WORDS = "Also restore the agent's files to this point";

export const RESTORE_FILES_SHORT_WORDS = "Restore the files too";

const FILES_RESTORED_WORDS =
  "The agent's files also go back to how they were here; its commits, and anything pushed, stay as they are.";

interface RewindAsk {
  readonly title: string;
  readonly body: string;
  readonly verb: string;
  readonly running: string;
}

export function revertAsk(takes: string | undefined, restoring: boolean): RewindAsk {
  const dropped = `Everything after it${takes === undefined ? "" : `, including ${takes},`} will be removed from the transcript, and the agent stopped if it is working.`;

  return {
    title: "Rewind conversation to this message?",
    body: restoring
      ? `${dropped} ${FILES_RESTORED_WORDS}`
      : `${dropped} Only the conversation goes back: changes the agent made to its files stay as they are.`,
    verb: restoring ? "Rewind conversation and files" : "Rewind conversation",
    running: "Rewinding",
  };
}

export function editSendAsk(
  takes: string | undefined,
  restoring: boolean,
  cuts: boolean,
): RewindAsk {
  const dropped = `Everything after it${takes === undefined ? "" : `, including ${takes},`} will be removed from the conversation, and the agent stopped if it is working.`;

  return {
    title: "Send the edited message?",
    body: !cuts
      ? `The agent is stopped if it is working. ${FILES_RESTORED_WORDS}`
      : restoring
        ? `${dropped} ${FILES_RESTORED_WORDS}`
        : `${dropped} Changes the agent made to its files stay as they are.`,
    verb: "Send message",
    running: "Sending",
  };
}

const PERSON_SENDERS: ReadonlySet<string> = new Set([AGENT_SENDER.MEMBER, AGENT_SENDER.FORMER]);

function writtenByPerson(message: AgentTranscriptMessage): boolean {
  const sender = message.sentBy;

  if (sender === undefined) return true;

  return sender.agent !== true && (sender.kind === undefined || PERSON_SENDERS.has(sender.kind));
}

type Takes = { userId: string | undefined; name: string; count: number }[];

function writtenByOther(message: AgentTranscriptMessage, readerId: string | undefined): boolean {
  const sender = message.sentBy;

  if (sender === undefined || !writtenByPerson(message)) return false;

  return sender.userId === undefined || (readerId !== undefined && sender.userId !== readerId);
}

function tally(takes: Takes, sender: NonNullable<AgentTranscriptMessage["sentBy"]>): void {
  const found = takes.find((each) => each.userId === sender.userId && each.name === sender.name);

  if (found === undefined) takes.unshift({ userId: sender.userId, name: sender.name, count: 1 });
  else found.count += 1;
}

function takesWords(takes: Takes): string | undefined {
  if (takes.length === 0) return undefined;

  return andList(takes.map((each) => `${countWords(each.count, MESSAGE)} from ${each.name}`));
}

type RewindPoints = {
  readonly editable: ReadonlySet<string>;
  readonly revertsAt: ReadonlyMap<string, string>;
  readonly followed: ReadonlySet<string>;
  readonly revertTakes: ReadonlyMap<string, string>;
  readonly editTakes: ReadonlyMap<string, string>;
  readonly restorable: ReadonlySet<string>;
};

export function rewindPoints(
  messages: readonly AgentTranscriptMessage[],
  pending: boolean,
  readerId: string | undefined,
  going: ReadonlySet<string> = new Set(),
  restores = false,
): RewindPoints {
  const editable = new Set<string>();
  const revertsAt = new Map<string, string>();
  const revertTakes = new Map<string, string>();
  const editTakes = new Map<string, string>();
  const restorable = new Set<string>();

  const followed = new Set(
    (pending ? messages : messages.slice(0, -1)).map((message) => message.id),
  );

  const takenFrom = new Map<string, string>();
  const takes: Takes = [];
  let next: string | undefined;

  for (let at = messages.length - 1; at >= 0; at -= 1) {
    const message = messages[at];

    if (message === undefined) continue;

    if (message.role !== MESSAGE_ROLE.USER) {
      if (next === undefined) continue;
      revertsAt.set(message.id, next);
      const dropped = takenFrom.get(next);

      if (dropped !== undefined) revertTakes.set(message.id, dropped);
      continue;
    }

    const opens = message.arrivedIn === undefined && opensTurn(message);
    const answered = message.clientId === undefined || !going.has(message.clientId);

    if (opens && answered && writtenByPerson(message)) {
      editable.add(message.id);
      const after = takesWords(takes);

      if (after !== undefined) editTakes.set(message.id, after);
    }

    if (message.sentBy !== undefined && writtenByOther(message, readerId)) {
      tally(takes, message.sentBy);
    }

    if (!opens) continue;

    if (restores && answered && message.filesRestorable === true) restorable.add(message.id);
    const from = takesWords(takes);

    if (from !== undefined) takenFrom.set(message.id, from);
    next = answered ? message.id : undefined;
  }

  return { editable, revertsAt, followed, revertTakes, editTakes, restorable };
}

export function editsInPlace(message: AgentTranscriptMessage, shown: string): boolean {
  return (
    shown !== "" &&
    commentLineOf(message) === undefined &&
    slackLineOf(message) === undefined &&
    spokenLineOf(message) === undefined
  );
}

function sameMembers(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  return a.size === b.size && [...a].every((member) => b.has(member));
}

function sameEntries(a: ReadonlyMap<string, string>, b: ReadonlyMap<string, string>): boolean {
  return a.size === b.size && [...a].every(([key, value]) => b.get(key) === value);
}

export function sameRewindPoints(a: RewindPoints, b: RewindPoints): boolean {
  return (
    sameMembers(a.editable, b.editable) &&
    sameEntries(a.revertsAt, b.revertsAt) &&
    sameMembers(a.followed, b.followed) &&
    sameEntries(a.revertTakes, b.revertTakes) &&
    sameEntries(a.editTakes, b.editTakes) &&
    sameMembers(a.restorable, b.restorable)
  );
}
