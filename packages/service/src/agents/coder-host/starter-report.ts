import type { DatabaseServices } from "@repo/database/core/query";
import {
  type Agent,
  readAgentOfConversation,
  readStandingStarter,
  readVisibleAgent,
} from "@repo/database/models/agent-store";
import { agentWakeupBooked } from "@repo/database/models/agent-wakeups";
import { chiefOfStaffOf } from "@repo/database/models/chief-of-staff";
import {
  readMessageByClientId,
  readRecords,
  type StoredMessageRecord,
} from "@repo/database/models/message-reads";
import { waitedTurnOf } from "@repo/database/models/turn-state";
import {
  type PausedAgentTurn,
  type SettledAgentTurn,
  storeWriter,
  TURN_PAUSE,
} from "@repo/database/models/writer";
import { agentFailureWords } from "@repo/features/agent-failure-words";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { AGENT_FAILURE, AGENT_KIND, AGENT_MESSAGE_LEAD } from "@repo/features/agent-wire";
import { redactCredentials } from "@repo/features/credential-redaction";
import { MENTION_KIND, withoutMemberLinks } from "@repo/features/mention-link";
import { agentName, modelLabel } from "@repo/features/model-label";
import { isChiefOfStaff } from "@repo/features/workspace-managers-model";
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
import { afterResponse } from "../../http/after-response.js";
import { logStoreFailure } from "../../http/store-failure.js";
import { settledTaskRefusal } from "../../tasks/task-finish.js";
import { workspaceStepOf, writtenMention } from "../written-mentions.js";
import { MAX_MESSAGE_WORDS_CHARS } from "./agent-message.js";
import { AGENT_WAKEUP } from "./agent-wakeup-bounds.js";
import { outsideTransaction } from "./outside-transaction.js";
import { agentLineSender, type SteerLine, steerAgent } from "./steer.js";
import { CODER_TOOL_SET } from "./tool-set.js";

const REPORT_HEAD_ROOM_CHARS = 500;

const REPORT_WORDS_CHARS = MAX_MESSAGE_WORDS_CHARS - REPORT_HEAD_ROOM_CHARS;

const REASON_CHARS = 600;

const CUT_MARK = "… (cut to fit; read_agent reads the rest)";

const NO_WORDS = "(it said nothing)";

const UNREAD_WORDS = "(it could not be read)";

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

const REASONED_FAILURES: ReadonlySet<string> = new Set([
  TURN_FAILURE.MODEL,
  TURN_FAILURE.SANDBOX,
  TURN_FAILURE.MACHINE_AWAY,
]);

function reasonOf(turn: SettledAgentTurn): string | undefined {
  if (turn.failure === null || !REASONED_FAILURES.has(turn.failure)) return undefined;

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

const mentionOf = (agent: Agent) =>
  Effect.map(workspaceStepOf(agent.userId, agent.organizationId), (step) =>
    writtenMention({ kind: MENTION_KIND.AGENT, agentId: agent.id }, agentName(agent), step),
  );

const reported = (
  sessionsFor: SessionsForAccount,
  hearer: Agent,
  agent: Agent,
  line: Pick<SteerLine, "text" | "mentionWords" | "clientKey">,
) =>
  Effect.flatMap(sessionsFor(hearer.userId), (agentSessions) =>
    steerAgent(agentSessions, storeWriter({ tools: CODER_TOOL_SET }), hearer.userId, hearer, {
      ...line,
      sender: agentLineSender(agent),
      metadata: { channel: MESSAGE_CHANNEL.AGENT_MESSAGE },
      waitsOutLimit: true,
    }),
  );

export const starterTold = (
  label: string,
  report: Effect.Effect<void, never, DatabaseServices>,
): Effect.Effect<void, never, DatabaseServices> => afterResponse(label, outsideTransaction(report));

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
    const starter = yield* readStandingStarter(agent.value);

    if (Option.isNone(starter)) return;

    const journal = yield* readMessageByClientId(
      turn.userId,
      turn.conversationId,
      CODER_TOOL_SET,
      turn.turnId,
    );

    const read = yield* readRecords(journal).pipe(Effect.tapError(logStoreFailure), Effect.option);
    const records = Option.getOrElse(read, () => []);

    if (
      turn.status === TURN_STATUS.SETTLED &&
      !(yield* quietlyFinished(agent.value, starter.value, records))
    ) {
      return;
    }

    const [newest] = records;
    const why = whyOf(turn);
    const room = REPORT_WORDS_CHARS - (why?.length ?? 0);

    const words = Option.isNone(read)
      ? UNREAD_WORDS
      : newest === undefined
        ? undefined
        : finalWords(newest.message, room);

    const mention = yield* mentionOf(agent.value);

    yield* reported(sessionsFor, starter.value, agent.value, {
      text: reportLine(mention, turn, why, words),
      mentionWords: withoutMemberLinks(reportLine(mention, turn, undefined, words)),
      clientKey: turn.turnId,
    });
  }).pipe(
    Effect.catchCause((cause) =>
      Effect.logWarning("a started agent's final message was not handed to its starter", {
        failure: causeKind(cause),
      }),
    ),
  );
}

const LIMIT_WORDS = {
  [TURN_PAUSE.PLAN_LIMIT]: "its plan's usage limit is reached",
  [TURN_PAUSE.USAGE_CAP]: "every plan it can use is at the usage cap its member set",
} as const;

const HEARER_PLACE = {
  STARTER: "an agent you started",
  CHIEF_OF_STAFF: "a Manager of the member you serve",
} as const;

interface PauseHearer {
  readonly agent: Agent;
  readonly place: (typeof HEARER_PLACE)[keyof typeof HEARER_PLACE];
}

const chiefOfStaffHearing = (agent: Agent) =>
  Effect.gen(function* () {
    if (
      agent.kind !== AGENT_KIND.MANAGER ||
      isChiefOfStaff(agent) ||
      agent.organizationId === null
    ) {
      return Option.none<Agent>();
    }

    const chiefId = yield* chiefOfStaffOf({
      userId: agent.userId,
      workspaceId: agent.organizationId,
    });

    return Option.isNone(chiefId)
      ? Option.none<Agent>()
      : yield* readVisibleAgent(agent.userId, chiefId.value);
  });

const pauseHearersOf = (agent: Agent) =>
  Effect.gen(function* () {
    const starter = yield* readStandingStarter(agent);
    const chief = yield* chiefOfStaffHearing(agent);
    const hearers: PauseHearer[] = [];

    if (
      Option.isSome(starter) &&
      Option.isNone(yield* settledTaskRefusal(starter.value.userId, starter.value.taskId))
    ) {
      hearers.push({ agent: starter.value, place: HEARER_PLACE.STARTER });
    }

    if (Option.isSome(chief) && hearers.every((hearer) => hearer.agent.id !== chief.value.id)) {
      hearers.push({ agent: chief.value, place: HEARER_PLACE.CHIEF_OF_STAFF });
    }

    return hearers;
  });

function pauseLine(
  mention: string,
  place: PauseHearer["place"],
  model: string,
  limit: string,
  resumesAt: string,
): string {
  return [
    `${AGENT_MESSAGE_LEAD} · ${mention}, ${place}, is paused: ${limit}.`,
    `It runs on ${modelLabel(model)} (${model}) and resumes on its own at ${resumesAt}. ` +
      `To have it go on sooner, move it to another provider's model with ${AGENT_TOOL.UPDATE_AGENT}.`,
  ].join("\n\n");
}

export function reportPause(
  sessionsFor: SessionsForAccount,
  turn: PausedAgentTurn,
): Effect.Effect<
  void,
  never,
  DatabaseServices | HttpClient.HttpClient | GitHubApp | SandboxRegistry
> {
  return Effect.gen(function* () {
    if (turn.reason === TURN_PAUSE.DEVICE_OFFLINE) return;
    const agent = yield* readAgentOfConversation(turn.userId, turn.conversationId);

    if (Option.isNone(agent)) return;
    const hearers = yield* pauseHearersOf(agent.value);

    if (hearers.length === 0) return;
    const waited = yield* waitedTurnOf(turn.turnId);

    if (Option.isNone(waited)) return;
    const resumesAt = waited.value.waitsUntil.toISOString();
    const mention = yield* mentionOf(agent.value);
    const limit = LIMIT_WORDS[turn.reason];

    for (const hearer of hearers) {
      const text = pauseLine(mention, hearer.place, agent.value.model, limit, resumesAt);

      yield* reported(sessionsFor, hearer.agent, agent.value, {
        text,
        mentionWords: withoutMemberLinks(text),
        clientKey: `${turn.turnId}:paused:${resumesAt}`,
      });
    }
  }).pipe(
    Effect.catchCause((cause) =>
      Effect.logWarning("an agent's pause was not handed to those it answers to", {
        failure: causeKind(cause),
      }),
    ),
  );
}
