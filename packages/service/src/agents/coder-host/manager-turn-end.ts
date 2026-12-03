/**
 * manager-turn-end.ts -- a Manager's turn a person's message opened never ends silently: its final words go to its chat, or the turn fails.
 *
 * A Manager reaches people only through its chat (`chat_send`, an
 * `inbox_post` landing there, a set `show_media` shows, a `chat_react`
 * reaction); its plain words stay in its transcript, which its page never
 * draws. So a turn that took a person's message of the chat in
 * (`chatOfLine`) and ends well with none of those is caught as its end
 * lands, before the turn settles: where its last step ended in words, they
 * are written to the chat as the Manager's message, as `chat_send` writes
 * one, in the thread the turn answers; where it ended in none, its end is
 * told as a failed one, so every client draws it as any failed turn
 * (Charles, Dec 3, 2026: "nothing happened, no error or anything").
 *
 * Only a person's own line opens a chat message, so an automation's run, a
 * wakeup, another agent's message, and a call's spoken lines owe no reply
 * here; a turn stopped, failed, or canceled already ends visibly; and a
 * coding agent keeps no chat.
 */

import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { stampAgentSaid } from "@repo/database/models/agent-chat-reads";
import { readAgentOfConversation } from "@repo/database/models/agent-store";
import { queryManagerChat } from "@repo/database/models/manager-chat-messages";
import { readManagerChatReactions } from "@repo/database/models/manager-chat-reactions";
import { readMessageByClientId } from "@repo/database/models/message-reads";
import type { ConversationTarget } from "@repo/database/models/writer";
import { AGENT_TOOL, storedToolName as journalNameOf } from "@repo/features/agent-tools";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import {
  RUN_EVENT,
  RUN_STATUS,
  type RunEvent,
  TURN_FAILURE,
  UI_PART_TYPE,
} from "@repo/features/turn-run";
import {
  isStoredToolPart,
  type StoredUIMessage,
  storedToolName,
  TOOL_PART_STATE,
} from "@repo/wire/ui-messages";
import { isTextUIPart } from "ai";
import { Clock, Effect, Option } from "effect";
import { MANAGER_SAID, turnThreadOf, writeManagerSaid } from "./manager-chat-row.js";
import { CODER_TOOL_SET } from "./tool-set.js";
import { readNativeTurnHanded } from "./turn-message.js";

/** What the record of a Manager's turn that ended without a word to the person who asked says. */
const NO_REPLY_DETAIL = "The Manager ended without replying";

/** The most of a turn's messages read: far more than a person sends one turn. */
const TURN_MESSAGES = 100;

/** The most of the Manager's newest messages read for one its turn sent: far more than one turn sends. */
const MANAGER_MESSAGES = 50;

type TurnEnded = Extract<RunEvent, { readonly kind: typeof RUN_EVENT.TURN_ENDED }>;

/** Whether a run's event is a turn's end that ended well, the one end a Manager may have left silent. */
export function isEndedWell(event: RunEvent): event is TurnEnded {
  return event.kind === RUN_EVENT.TURN_ENDED && event.status === RUN_STATUS.SUCCEEDED;
}

/** Whether a part of the turn's journal is an `inbox_post` call that posted, by the name the journal keeps it under; a refused one settles as an error. */
function isInboxPost(part: StoredUIMessage["parts"][number]): boolean {
  return (
    isStoredToolPart(part) &&
    storedToolName(part) === journalNameOf(AGENT_TOOL.POST_THREAD) &&
    part.state === TOOL_PART_STATE.OUTPUT_AVAILABLE
  );
}

/**
 * The words the turn ended in: the texts of its last step, joined; none
 * where that step made a call or said nothing. Note that the step is read
 * whole rather than past its call, because words a step formed before its
 * call may be written after it, as the step's close tells them, while a
 * call's answer closes its step, so words said after it stand in a step of
 * their own.
 */
function finalWords(journal: StoredUIMessage): string | undefined {
  const lastStart = journal.parts.findLastIndex((part) => part.type === UI_PART_TYPE.STEP_START);
  const lastStep = journal.parts.slice(lastStart + 1);

  if (lastStep.some((part) => isStoredToolPart(part))) return undefined;

  const said = lastStep
    .flatMap((part) => (isTextUIPart(part) && part.text.trim() !== "" ? [part.text.trim()] : []))
    .join("\n\n");

  return said === "" ? undefined : said;
}

/**
 * The end of a Manager's turn that ended well, as it should land, as the
 * header says: as told where the turn owes no reply here or gave one; as
 * told once its final words stand in its chat; and failed, saying so,
 * where it ended in none or the chat would not keep them. A coding
 * agent's lands as told.
 */
export function managerTurnEnd(
  target: ConversationTarget,
  end: TurnEnded,
): Effect.Effect<RunEvent, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const { userId, conversationId } = target;
    const agent = yield* readAgentOfConversation(userId, conversationId);

    if (Option.isNone(agent) || agent.value.kind !== AGENT_KIND.MANAGER) return end;
    const manager = agent.value;

    const failed: TurnEnded = {
      ...end,
      status: RUN_STATUS.FAILED,
      failure: TURN_FAILURE.NO_REPLY,
      failureDetail: NO_REPLY_DETAIL,
    };

    const taken = yield* queryManagerChat(userId, manager.id, {
      takenBy: end.turnId,
      limit: TURN_MESSAGES,
    });

    if (taken.length === 0) return end;

    // Note that a spoken turn's reply is its plain text, which the voice says and the chat keeps as the voice's line, so a typed line it also took is answered there.
    if ((yield* readNativeTurnHanded(target)).spoken === true) return end;

    const sent = yield* queryManagerChat(userId, manager.id, {
      from: { manager: true },
      limit: MANAGER_MESSAGES,
    });

    if (sent.some((message) => message.turnId === end.turnId)) return end;

    // Note that a 👍 on the person's message is the Manager's own acknowledgment (`chat_react`), so it is a reply.
    const reactions = yield* readManagerChatReactions(
      userId,
      manager.id,
      taken.map((message) => message.id),
    );

    const reacted = [...reactions.values()].some((given) =>
      given.some((reaction) => reaction.reactorKind === MANAGER_CHAT_AUTHOR.AGENT),
    );

    if (reacted) return end;

    const journal = yield* readMessageByClientId(
      userId,
      conversationId,
      CODER_TOOL_SET,
      end.turnId,
    );

    const [newest] = journal.ok ? journal.value : [];

    // Note that an `inbox_post` on a thread the Manager posted before it asked in its chat writes no chat row, but reaches the person all the same.
    if (newest?.message.parts.some(isInboxPost) === true) return end;
    const words = newest === undefined ? undefined : finalWords(newest.message);

    if (words === undefined) return failed;
    const thread = yield* turnThreadOf(manager);

    const written = yield* writeManagerSaid(manager, {
      clientKey: end.turnId,
      text: words,
      attachments: [],
      ...(thread === undefined ? undefined : { inReplyTo: thread }),
    });

    if (written.kind !== MANAGER_SAID.KEPT) return failed;
    yield* stampAgentSaid(manager.id, new Date(yield* Clock.currentTimeMillis));

    return end;
  });
}
