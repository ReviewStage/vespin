import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { listPublishedAgentsById, taskNamesOf } from "@repo/database/models/agent-store";
import { taskIdOfNumber } from "@repo/database/models/task-number-store";
import { type FoundPage, readPageById } from "@repo/database/models/task-pages";
import { numberedTasksIn } from "@repo/features/mention-link";
import { messageLinksIn } from "@repo/features/message-preview-wire";
import { agentName } from "@repo/features/model-label";
import { PAGE_OWNER, type PageLine, type PageOwner } from "@repo/features/page-wire";
import type { Task } from "@repo/features/task-wire";
import { Effect, Option, Schema } from "effect";
import { listMembers } from "../accounts/workspace-members.js";
import { wireUuidSchema } from "../core.js";
import {
  type AgentViewer,
  answerableTaskIds,
  privateToAnother,
  publicOrOwnAgentIds,
} from "./answer-reach.js";
import {
  MENTIONED_BOUNDS,
  type MentionedAgent,
  type MentionedMessage,
  type MentionedPerson,
  type MentionedReads,
  mentionedIds,
  NO_MENTIONED_READS,
} from "./mentioned-context.js";
import { readMessageAs } from "./message-quotes.js";

export interface MentionPlace {
  readonly task: Task | undefined;
  readonly workspaceId: string;
  readonly viewer: AgentViewer | undefined;
  readonly senderWords: string;
}

const uuidOf = Schema.decodeUnknownOption(wireUuidSchema);

const readPages = (userId: string, place: MentionPlace, named: readonly string[]) =>
  Effect.gen(function* () {
    const read = new Map<string, FoundPage>();

    for (const pageId of named.flatMap((id) => Option.toArray(uuidOf(id)))) {
      const page = yield* readPageById(yield* memberDb(userId), pageId, undefined);

      if (Option.isSome(page) && page.value.workspaceId === place.workspaceId) {
        read.set(pageId, page.value);
      }
    }

    const taskIds = [...read.values()].flatMap(({ home }) =>
      home?.kind === PAGE_OWNER.TASK ? [home.taskId] : [],
    );

    const agentIds = [...read.values()].flatMap(({ home }) =>
      home?.kind === PAGE_OWNER.AGENT ? [home.agentId] : [],
    );

    const reachedTasks = yield* answerableTaskIds(place.viewer, taskIds);
    const reachedAgents = yield* publicOrOwnAgentIds(place.viewer, agentIds);

    const reached = (home: PageOwner | null) =>
      home === null ||
      (home.kind === PAGE_OWNER.TASK
        ? reachedTasks.has(home.taskId)
        : reachedAgents.has(home.agentId));

    return new Map<string, PageLine>(
      [...read].flatMap(([pageId, { home, page }]) => (reached(home) ? [[pageId, page]] : [])),
    );
  });

const readAgents = (userId: string, place: MentionPlace, named: readonly string[]) =>
  Effect.gen(function* () {
    const found = new Map<string, MentionedAgent>();
    const ids = named.flatMap((id) => Option.toArray(uuidOf(id)));

    if (ids.length === 0) return found;
    const read = yield* listPublishedAgentsById(userId, ids);

    const standing = read.filter(
      ({ agent }) =>
        agent.organizationId === place.workspaceId && !privateToAnother(place.viewer, agent),
    );

    const tasks = yield* taskNamesOf(
      userId,
      standing.flatMap(({ agent }) => (agent.taskId === null ? [] : [agent.taskId])),
    );

    for (const { agent, published } of standing) {
      const { taskId } = agent;
      const task = taskId === null ? undefined : tasks.get(taskId);
      found.set(agent.id, {
        id: agent.id,
        name: agentName(agent),
        task: taskId === null || task === undefined ? null : { id: taskId, name: task.name },
        repository: agent.homeRepository,
        branch: agent.homeBranch,
        pullRequest: published === null ? null : { number: published.number, url: published.url },
        archived: agent.archivedAt !== null,
      });
    }

    return found;
  });

const readPeople = (workspaceId: string, named: readonly string[]) =>
  Effect.map(
    listMembers(workspaceId),
    (members) =>
      new Map<string, MentionedPerson>(
        members
          .filter((member) => named.includes(member.userId))
          .map(({ userId, name, role }) => [userId, { userId, name, role }]),
      ),
  );

const readNumberedTasks = (userId: string, words: string) =>
  Effect.gen(function* () {
    const found = new Map<string, Map<number, string>>();

    for (const { workspace, number } of numberedTasksIn(words)) {
      const taskId = yield* taskIdOfNumber(yield* memberDb(userId), workspace, number);

      if (Option.isNone(taskId)) continue;
      const numbers = found.get(workspace) ?? new Map<number, string>();
      found.set(workspace, numbers.set(number, taskId.value));
    }

    return found;
  });

const readMessages = (userId: string, place: MentionPlace) =>
  Effect.forEach(messageLinksIn(place.senderWords, MENTIONED_BOUNDS.MESSAGES), (key) =>
    Effect.map(
      readMessageAs({ userId, workspaceId: place.workspaceId, viewer: place.viewer }, key),
      (read): MentionedMessage => ({
        messageId: key.messageId,
        preview: Option.getOrUndefined(read)?.preview,
      }),
    ),
  );

export function readMentioned(
  userId: string,
  words: string,
  place: MentionPlace,
): Effect.Effect<MentionedReads, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const { task } = place;
    const tasks = yield* readNumberedTasks(userId, words);
    const named = mentionedIds(words, task, tasks);
    const messages = yield* readMessages(userId, place);

    if (named.pages.length === 0 && named.agents.length === 0 && named.people.length === 0) {
      return { ...NO_MENTIONED_READS, tasks, messages };
    }

    return yield* Effect.all({
      pages: readPages(userId, place, named.pages),
      agents: readAgents(userId, place, named.agents),
      people:
        named.people.length === 0
          ? Effect.succeed(new Map<string, MentionedPerson>())
          : readPeople(place.workspaceId, named.people),
      tasks: Effect.succeed(tasks),
      messages: Effect.succeed(messages),
    });
  });
}
