import type { DatabaseServices } from "@repo/database/core/query";
import { type Agent, readAgent } from "@repo/database/models/agent-store";
import { agentWakeupBooked } from "@repo/database/models/agent-wakeups";
import {
  readMessageByClientId,
  type StoredMessageRecord,
} from "@repo/database/models/message-reads";
import { type SettledAgentTurn, storeWriter } from "@repo/database/models/writer";
import type { BootFailure } from "@repo/features/agent-boot";
import { bootFailedWords } from "@repo/features/agent-boot-words";
import { agentFailureWords } from "@repo/features/agent-failure-words";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { AGENT_FAILURE, AGENT_MESSAGE_LEAD } from "@repo/features/agent-wire";
import { redactCredentials } from "@repo/features/credential-redaction";
import { MENTION_KIND, withoutMemberLinks } from "@repo/features/mention-link";
import { agentName } from "@repo/features/model-label";
import { causeKind } from "@repo/runtime/effect";
import type { SandboxRegistry } from "@repo/sandbox";
import { TURN_STATUS } from "@repo/wire";
import {
  isStoredToolPart,
  type StoredUIMessage,
  storedToolName,
  TOOL_PART_STATE,
} from "@repo/wire/ui-messages";
import { isTextUIPart } from "ai";
import { Clock, Duration, Effect, Option, Predicate } from "effect";
import type { HttpClient } from "effect/http";
import type { SessionsForAccount } from "../../automations/automation-runs.js";
import { ACTION_RESULT_STATUS, MESSAGE_CHANNEL, TURN_FAILURE } from "../../core.js";
import type { GitHubApp } from "../../github/github-app.js";
import { settledTaskRefusal } from "../../tasks/task-finish.js";
import { workspaceStepOf, writtenMention } from "../written-mentions.js";
import { MAX_MESSAGE_WORDS_CHARS } from "./agent-message.js";
import { AGENT_WAKEUP } from "./agent-wakeup-bounds.js";
import { agentLineSender, steerAgent } from "./steer.js";
import { CODER_TOOL_SET } from "./tool-set.js";

const REPORT_HEAD_ROOM_CHARS = 500;

const REPORT_WORDS_CHARS = MAX_MESSAGE_WORDS_CHARS - REPORT_HEAD_ROOM_CHARS;

const REASON_CHARS = 600;

const CUT_MARK = "… (cut to fit; read_agent reads the rest)";

const NO_WORDS = "(it said nothing)";

const REASON_CUT_MARK = "…";

export function lastSaid(journal: StoredUIMessage): string | undefined {
  return journal.parts
    .flatMap((part) =>
      isTextUIPart(part) && part.text.trim().length > 0 ? [part.text.trim()] : [],
    )
    .at(-1);
}

function finalWords(journal: StoredUIMessage, room: number): string | undefined {
  const last = lastSaid(journal);

  if (last === undefined) return undefined;

  return last.length > room ? `${last.slice(0, room - CUT_MARK.length)}${CUT_MARK}` : last;
}

function messaged(journal: StoredUIMessage, starter: Agent): boolean {
  return journal.parts.some(
    (part) =>
      isStoredToolPart(part) &&
      storedToolName(part) === AGENT_TOOL.MESSAGE_AGENT &&
      part.state === TOOL_PART_STATE.OUTPUT_AVAILABLE &&
      Predicate.hasProperty(part.output, "status") &&
      part.output.status === ACTION_RESULT_STATUS.ACCEPTED &&
      Predicate.hasProperty(part.output, "agent") &&
      Predicate.hasProperty(part.output.agent, "id") &&
      part.output.agent.id === starter.id,
  );
}

const quietlyFinished = (agent: Agent, starter: Agent, records: readonly StoredMessageRecord[]) =>
  Effect.gen(function* () {
    if (records.some((record) => messaged(record.message, starter))) return false;

    if (Option.isSome(yield* settledTaskRefusal(starter.userId, starter.taskId))) return false;
    const now = yield* Clock.currentTimeMillis;
    const dueSince = new Date(now - Duration.toMillis(AGENT_WAKEUP.RETAINED_PAST_DUE));

    return !(yield* agentWakeupBooked(agent.id, dueSince));
  });

function ended(turn: SettledAgentTurn): string {
  if (turn.status === TURN_STATUS.SETTLED) return "finished its turn";

  if (turn.failure === TURN_FAILURE.PLAN_LIMIT) {
    return `was stopped: ${agentFailureWords(AGENT_FAILURE.PLAN_LIMIT, undefined)}`;
  }

  return `failed its turn${turn.failure === null ? "" : ` (${turn.failure})`}`;
}

function reasonOf(turn: SettledAgentTurn): string | undefined {
  if (turn.failure !== TURN_FAILURE.MODEL) return undefined;
  const reason = redactCredentials(turn.failureDetail ?? "").trim();

  if (reason.length === 0) return undefined;

  return reason.length > REASON_CHARS
    ? `${reason.slice(0, REASON_CHARS - REASON_CUT_MARK.length)}${REASON_CUT_MARK}`
    : reason;
}

function whyOf(turn: SettledAgentTurn): string | undefined {
  const reason = reasonOf(turn);

  return reason === undefined ? undefined : `Why it failed: ${reason}`;
}

function reportLine(
  mention: string,
  turn: SettledAgentTurn,
  why: string | undefined,
  words: string | undefined,
): string {
  const head = `${AGENT_MESSAGE_LEAD} · ${mention}, an agent you started, ${ended(turn)}.`;

  return [head, ...(why === undefined ? [] : [why]), "Its final message:", words ?? NO_WORDS].join(
    "\n\n",
  );
}

const starterOf = (agent: Agent) =>
  Effect.gen(function* () {
    if (agent.startedByAgentId === null) return Option.none<Agent>();
    const starter = yield* readAgent(agent.userId, agent.startedByAgentId);

    return Option.filter(
      starter,
      (found) => found.archivedAt === null && found.organizationId === agent.organizationId,
    );
  });

export function reportToStarter(
  sessionsFor: SessionsForAccount,
  turn: SettledAgentTurn,
  agent: Option.Option<Agent>,
): Effect.Effect<
  void,
  never,
  DatabaseServices | HttpClient.HttpClient | GitHubApp | SandboxRegistry
> {
  return Effect.gen(function* () {
    if (turn.status !== TURN_STATUS.FAILED && turn.status !== TURN_STATUS.SETTLED) return;

    if (Option.isNone(agent)) return;
    const starter = yield* starterOf(agent.value);

    if (Option.isNone(starter)) return;

    const journal = yield* readMessageByClientId(
      turn.userId,
      turn.conversationId,
      CODER_TOOL_SET,
      turn.turnId,
    );

    const records = journal.ok ? journal.value : [];

    if (
      turn.status === TURN_STATUS.SETTLED &&
      !(yield* quietlyFinished(agent.value, starter.value, records))
    ) {
      return;
    }

    const [newest] = records;
    const why = whyOf(turn);
    const room = REPORT_WORDS_CHARS - (why?.length ?? 0);
    const words = newest === undefined ? undefined : finalWords(newest.message, room);
    const step = yield* workspaceStepOf(turn.userId, agent.value.organizationId);

    const mention = writtenMention(
      { kind: MENTION_KIND.AGENT, agentId: agent.value.id },
      agentName(agent.value),
      step,
    );

    const agentSessions = yield* sessionsFor(turn.userId);
    yield* steerAgent(
      agentSessions,
      storeWriter({ tools: CODER_TOOL_SET }),
      turn.userId,
      starter.value,
      {
        text: reportLine(mention, turn, why, words),
        mentionWords: withoutMemberLinks(reportLine(mention, turn, undefined, words)),
        clientKey: turn.turnId,
        sender: agentLineSender(agent.value),
        metadata: { channel: MESSAGE_CHANNEL.AGENT_MESSAGE },
      },
    );
  }).pipe(
    Effect.catchCause((cause) =>
      Effect.logWarning("a started agent's final message was not handed to its starter", {
        failure: causeKind(cause),
      }),
    ),
  );
}

export interface FailedBoot {
  readonly attempt: number;
  readonly failure: BootFailure;
}

export function reportBootFailureToStarter(
  sessionsFor: SessionsForAccount,
  agent: Agent,
  boot: FailedBoot,
): Effect.Effect<void, never, DatabaseServices | HttpClient.HttpClient | SandboxRegistry> {
  return Effect.gen(function* () {
    const starter = yield* starterOf(agent);

    if (Option.isNone(starter)) return;
    const step = yield* workspaceStepOf(agent.userId, agent.organizationId);

    const mention = writtenMention(
      { kind: MENTION_KIND.AGENT, agentId: agent.id },
      agentName(agent),
      step,
    );

    const text = `${AGENT_MESSAGE_LEAD} · ${mention}, an agent you started, failed to boot. ${bootFailedWords(boot.failure)}`;
    const agentSessions = yield* sessionsFor(agent.userId);
    yield* steerAgent(
      agentSessions,
      storeWriter({ tools: CODER_TOOL_SET }),
      agent.userId,
      starter.value,
      {
        text,
        mentionWords: withoutMemberLinks(text),
        clientKey: `boot-failed:${agent.id}:${boot.attempt}`,
        sender: agentLineSender(agent),
        metadata: { channel: MESSAGE_CHANNEL.AGENT_MESSAGE },
      },
    );
  }).pipe(
    Effect.catchCause((cause) =>
      Effect.logWarning("a started agent's boot failure was not handed to its starter", {
        failure: causeKind(cause),
      }),
    ),
  );
}
