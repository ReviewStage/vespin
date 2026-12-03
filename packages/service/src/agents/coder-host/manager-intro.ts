/**
 * manager-intro.ts -- a Manager's first turn, its own introduction, opened once by a kickoff its chat never shows.
 *
 * Every Manager opens its chat on its own words: its first turn is opened
 * by a kickoff line, the app's (`APP_LINE_METADATA`) rather than a person's,
 * so no message of the chat holds it (`manager-chat-line.ts`), and the
 * Manager answers it in the chat as it answers anyone. Its words are a
 * script, one message to a line: its name, then with instructions what they
 * have it own and three ways it could start, and without them a question of
 * what it should be in charge of. It is sent once, as the Manager is made,
 * by every make alike (`introduceMadeManager`: New Manager and
 * `create_manager` through `startManager`, and a member's Chief of Staff
 * through `chiefOfStaffEnsured`), and only to a Manager of its starter's
 * that has had no turn. Nothing checks a credential first: a member makes a
 * Manager only with a credential that pays (a Start refuses one without, and
 * setup connects an agent before the Chief of Staff is made), and a steer
 * refused all the same is logged by the make, and nothing asks again. A Chief of
 * Staff differs only in the name it gives. The kickoff goes under one key
 * per conversation, so it is sent at most once.
 */

import type { DatabaseServices } from "@repo/database/core/query";
import { type Agent, readAgent } from "@repo/database/models/agent-store";
import { latestTurnsOf } from "@repo/database/models/message-reads";
import { APP_LINE_METADATA, storeWriter } from "@repo/database/models/writer";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { AGENT_KIND, MANAGER_ROLE } from "@repo/features/agent-wire";
import { catchAllButInterrupt, causeKind } from "@repo/runtime/effect";
import { Effect, Option } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import { type HostedRefusal, hostedStoreOrUnavailable } from "../../http/http-effect.js";
import type { AgentSessions, TypedTurn } from "../sessions/agent-sessions.js";
import { agentLineSender, STEER_OUTCOME, steerAgent } from "./steer.js";
import { CODER_TOOL_SET } from "./tool-set.js";

/** The key every Manager's kickoff goes under, one per conversation, so a second ask finds the first's line and sends nothing; a queue held while its first launch boots shows no line under it (`wireQueue`). */
export const MANAGER_INTRO_KEY = "manager-intro";

/** The name a Manager's introduction gives where it is a Chief of Staff, and where it has no title. */
const INTRO_NAME = {
  CHIEF_OF_STAFF: "your Chief of Staff",
  UNTITLED: "your new Manager",
} as const;

/** The name a Manager introduces itself by: "your Chief of Staff" for one, else its title. */
function introName(agent: Pick<Agent, "managerRole" | "title">): string {
  if (agent.managerRole === MANAGER_ROLE.CHIEF_OF_STAFF) return INTRO_NAME.CHIEF_OF_STAFF;

  const title = agent.title?.trim() ?? "";

  return title === "" ? INTRO_NAME.UNTITLED : title;
}

/**
 * The kickoff that opens a Manager's first turn: the script its
 * introduction says, as Charles wrote it, its name filled in here and its
 * braces left to the Manager, read from whether it has instructions. Each
 * line is a message of its own, so the chat opens on them as a person
 * types.
 */
function managerKickoff(agent: Pick<Agent, "managerRole" | "title" | "instructions">): string {
  const name = introName(agent);
  const instructed = (agent.instructions?.trim() ?? "") !== "";

  const script = instructed
    ? [
        `Hi, I'm ${name}.`,
        "I'll be in charge of {one line on what your instructions have you own}.",
        "How should I get started? I can {suggestion 1}, {suggestion 2}, or {suggestion 3}.",
      ]
    : [`Hi, I'm ${name}.`, "What do you want me to be in charge of?"];

  // Note that the last line's suggestions go out as a decide ask, so the user taps one rather than finding an empty reply box.
  const closing = instructed
    ? `Call \`${AGENT_TOOL.SEND_TO_USER}\` once per line, in this order. Send the first two with no ask, and the last with a decide ask whose options are its three suggestions, recommending none.`
    : `Call \`${AGENT_TOOL.SEND_TO_USER}\` once per line, in this order, each with no ask.`;

  const firstSuggestion =
    instructed && agent.managerRole === MANAGER_ROLE.CHIEF_OF_STAFF
      ? [
          "For your first suggestion, offer to look through the user's repositories and set up a team of Managers.",
        ]
      : [];

  return [
    "Send exactly these as separate messages in your chat, filling in the braces:",
    ...script,
    closing,
    ...firstSuggestion,
  ].join("\n");
}

/**
 * The Manager's first turn opened on its kickoff where it has had none:
 * whether this sent it. Note that a credential is not checked here: a
 * refusal of the steer, as any message's, fails this, which the make it
 * hangs off logs.
 */
const introducedManager = /* @__PURE__ */ Effect.fnUntraced(function* (
  agentSessions: Effect.Effect<
    AgentSessions<TypedTurn>,
    HostedRefusal,
    HttpClient.HttpClient | DatabaseServices
  >,
  agentId: string,
  userId: string,
) {
  const read = yield* hostedStoreOrUnavailable(readAgent(userId, agentId));

  if (Option.isNone(read)) return false;
  const agent = read.value;

  // Note that only the Manager's starter is asked, since its turns are read as theirs and the kickoff names them.
  if (agent.kind !== AGENT_KIND.MANAGER || agent.archivedAt !== null || agent.userId !== userId) {
    return false;
  }

  const turns = yield* hostedStoreOrUnavailable(latestTurnsOf(userId, [agent.conversationId]));

  if (turns.size > 0) return false;

  const outcome = yield* Effect.flatMap(agentSessions, (sessions) =>
    steerAgent(sessions, storeWriter({ tools: CODER_TOOL_SET }), userId, agent, {
      text: managerKickoff(agent),
      clientKey: MANAGER_INTRO_KEY,
      sender: agentLineSender(agent),
      metadata: APP_LINE_METADATA,
    }),
  );

  return outcome === STEER_OUTCOME.SENT || outcome === STEER_OUTCOME.QUEUED;
});

/**
 * The kickoff of a Manager just made, as every make sends it (`startManager`,
 * `chiefOfStaffEnsured`): sent where it is ready, and a failure logged by its
 * kind alone, never failing the make it hangs off, and never tried again.
 */
export function introduceMadeManager(
  agentSessions: Effect.Effect<
    AgentSessions<TypedTurn>,
    HostedRefusal,
    HttpClient.HttpClient | DatabaseServices
  >,
  agentId: string,
  userId: string,
) {
  return catchAllButInterrupt(
    Effect.asVoid(introducedManager(agentSessions, agentId, userId)),
    (cause) => Effect.logWarning(`a new Manager's kickoff was not sent: ${causeKind(cause)}`),
  );
}
