import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { type Agent, readVisibleAgent } from "@repo/database/models/agent-store";
import { readAutomation } from "@repo/database/models/automation-store";
import { readCommentThreadHome } from "@repo/database/models/comment-threads";
import { taskIdOfNumber } from "@repo/database/models/task-number-store";
import { readPageById } from "@repo/database/models/task-pages";
import { readTaskWorkspace } from "@repo/database/models/task-store";
import { workspaceIdOfSlug } from "@repo/database/models/workspace-slug-store";
import { isWorkspaceMember } from "@repo/database/models/workspace-store";
import {
  commentPlace,
  LINK_DESTINATION,
  type LinkDestination,
  linkOf,
  pageOfPlace,
  readLink,
  taskNumberOf,
  withTaskId,
} from "@repo/features/link-grammar";
import { homeLinksIn } from "@repo/features/mention-link";
import { PAGE_OWNER } from "@repo/features/page-wire";
import { Effect, Option, Result, Schema } from "effect";
import {
  isRecord,
  isWireArray,
  isWireString,
  type UnparsedWireValue,
  type WireValue,
  wireUuidSchema,
} from "../core.js";
import { readInboxItemHome } from "../inbox/inbox-store.js";
import { missedLinksWords } from "./link-rule.js";

const LINK_MISS = {
  TASK: "no task you can open has that id or key",
  PAGE: "no page of this workspace you can open has that id",
  AGENT: "no agent of this workspace has that id",
  PERSON: "no member of this workspace has that id",
  AUTOMATION: "no automation of this workspace you can open has that id",
  THREAD: "no thread of this workspace you can open has that id",
  COMMENT: "no comment thread on that task you can open has that id",
} as const;

type LinkMiss = (typeof LINK_MISS)[keyof typeof LINK_MISS];

type PlaceRead = Effect.Effect<
  Result.Result<LinkDestination, LinkMiss>,
  StoreFailure,
  DatabaseServices
>;

type PagePlace = Extract<LinkDestination, { readonly kind: typeof LINK_DESTINATION.PAGE }>;

const isUuid = Schema.is(wireUuidSchema);

const SLUG = /^[A-Za-z0-9_-]+$/u;

const LABEL_END = /(?<!\\)\]\(/u;

interface LinkSender {
  readonly userId: string;
  readonly workspaceId: string;
}

const pageRead = ({ userId, workspaceId }: LinkSender, place: PagePlace): PlaceRead =>
  Effect.gen(function* () {
    const { pageId } = place;

    if (!isUuid(pageId)) return Result.fail(LINK_MISS.PAGE);
    const found = yield* readPageById(yield* memberDb(userId), pageId, undefined);

    if (Option.isNone(found) || found.value.workspaceId !== workspaceId) {
      return Result.fail(LINK_MISS.PAGE);
    }

    const { home } = found.value;

    if (home === null) return Result.fail(LINK_MISS.PAGE);
    const at = place.anchor === undefined ? {} : { anchor: place.anchor };

    return Result.succeed(
      home.kind === PAGE_OWNER.TASK
        ? { kind: LINK_DESTINATION.PAGE, taskId: home.taskId, pageId, ...at }
        : { kind: LINK_DESTINATION.PAGE, agentId: home.agentId, pageId, ...at },
    );
  });

const taskIdRead = (
  { userId }: LinkSender,
  workspaceStep: string,
  place: LinkDestination,
  taskId: string,
) =>
  Effect.gen(function* () {
    const number = taskNumberOf(place);

    if (number !== undefined) {
      return Option.match(yield* taskIdOfNumber(yield* memberDb(userId), workspaceStep, number), {
        onNone: () => Result.fail(LINK_MISS.TASK),
        onSome: (found) => Result.succeed(found),
      });
    }

    if (!isUuid(taskId)) return Result.fail(LINK_MISS.TASK);
    const workspace = yield* readTaskWorkspace(yield* memberDb(userId), taskId);

    return Option.isSome(workspace) ? Result.succeed(taskId) : Result.fail(LINK_MISS.TASK);
  });

const agentOf = (
  { userId, workspaceId }: LinkSender,
  agentId: string,
  taskId: string | undefined,
) =>
  isUuid(agentId)
    ? Effect.map(
        readVisibleAgent(userId, agentId),
        Option.filter((agent) => agent.organizationId === workspaceId || agent.taskId === taskId),
      )
    : Effect.succeed(Option.none<Agent>());

const automationStands = ({ userId, workspaceId }: LinkSender, automationId: string) =>
  isUuid(automationId)
    ? Effect.map(
        Effect.flatMap(memberDb(userId), (db) => readAutomation(db, automationId)),
        (found) => Option.exists(found, (automation) => automation.organizationId === workspaceId),
      )
    : Effect.succeed(false);

const threadStands = ({ userId, workspaceId }: LinkSender, itemId: string) =>
  isUuid(itemId)
    ? Effect.map(
        Effect.flatMap(memberDb(userId), (db) => readInboxItemHome(db, itemId)),
        Option.exists((home) => home.workspaceId === workspaceId),
      )
    : Effect.succeed(false);

const commentStands = (
  { userId, workspaceId }: LinkSender,
  threadId: string,
  taskId: string | null,
) =>
  Effect.map(
    Effect.flatMap(memberDb(userId), (db) => readCommentThreadHome(db, threadId, workspaceId)),
    Option.exists((home) => home.taskId === taskId),
  );

const placeRead = (sender: LinkSender, workspaceStep: string, place: LinkDestination): PlaceRead =>
  Effect.gen(function* () {
    if (place.kind === LINK_DESTINATION.PAGE) return yield* pageRead(sender, place);
    const onPage = pageOfPlace(place);

    if (place.kind === LINK_DESTINATION.COMMENT && onPage !== undefined) {
      const page = yield* pageRead(sender, onPage);

      if (Result.isFailure(page)) return page;
      const read = page.success;

      if (read.kind !== LINK_DESTINATION.PAGE) return page;
      const holder = "taskId" in read ? { taskId: read.taskId } : { agentId: read.agentId };
      const linked = commentPlace(holder, place.threadId, { pageId: read.pageId });
      const homeTask = "taskId" in read ? read.taskId : null;

      return linked !== undefined && (yield* commentStands(sender, place.threadId, homeTask))
        ? Result.succeed(linked)
        : Result.fail(LINK_MISS.COMMENT);
    }

    const writtenTaskId = "taskId" in place ? place.taskId : undefined;

    const taskId =
      writtenTaskId === undefined
        ? Result.succeed(undefined)
        : yield* taskIdRead(sender, workspaceStep, place, writtenTaskId);

    if (Result.isFailure(taskId)) return Result.fail(taskId.failure);
    const tasked = taskId.success === undefined ? place : withTaskId(place, taskId.success);

    const agent =
      "agentId" in tasked ? yield* agentOf(sender, tasked.agentId, taskId.success) : undefined;

    if (agent !== undefined && Option.isNone(agent)) return Result.fail(LINK_MISS.AGENT);
    const agentTaskId = agent?.value.taskId;
    const elsewhere = taskId.success !== undefined && agentTaskId !== undefined;

    if (elsewhere && agentTaskId === null) return Result.fail(LINK_MISS.AGENT);
    const read = elsewhere && agentTaskId !== null ? withTaskId(tasked, agentTaskId) : tasked;

    if (
      read.kind === LINK_DESTINATION.PERSON &&
      !(yield* isWorkspaceMember(read.userId, sender.workspaceId))
    ) {
      return Result.fail(LINK_MISS.PERSON);
    }

    if (
      (read.kind === LINK_DESTINATION.AUTOMATION ||
        read.kind === LINK_DESTINATION.AUTOMATION_RUN) &&
      !(yield* automationStands(sender, read.automationId))
    ) {
      return Result.fail(LINK_MISS.AUTOMATION);
    }

    if (read.kind === LINK_DESTINATION.INBOX_ITEM && !(yield* threadStands(sender, read.itemId))) {
      return Result.fail(LINK_MISS.THREAD);
    }

    if (
      read.kind === LINK_DESTINATION.COMMENT &&
      !(yield* commentStands(sender, read.threadId, "taskId" in read ? read.taskId : null))
    ) {
      return Result.fail(LINK_MISS.COMMENT);
    }

    return Result.succeed(read);
  });

const ownStep = ({ userId, workspaceId }: LinkSender, step: string) =>
  step === workspaceId || !SLUG.test(step)
    ? Effect.succeed(step === workspaceId)
    : Effect.map(workspaceIdOfSlug(userId, step), Option.contains(workspaceId));

function destinationAt(written: string, target: string): number {
  const label = written.startsWith("[") ? written.search(LABEL_END) : -1;

  return written.indexOf(target, label === -1 ? 0 : label);
}

export const checkedLinks = (
  sender: LinkSender,
  text: string,
): Effect.Effect<Result.Result<string, string>, StoreFailure, DatabaseServices> =>
  Effect.gen(function* () {
    const links = homeLinksIn(text);

    if (links.length === 0) return Result.succeed(text);
    const ownSteps = new Map<string, boolean>();
    const moved = new Map<string, string>();
    const missed = new Map<string, LinkMiss>();

    for (const { target } of links) {
      const written = readLink(target);

      if (moved.has(target) || missed.has(target) || written === undefined) continue;

      const step = written.workspace;
      const own = ownSteps.get(step) ?? (yield* ownStep(sender, written.workspace));
      ownSteps.set(step, own);

      if (!own) continue;
      const read = yield* placeRead(sender, written.workspace, written.place);

      if (Result.isFailure(read)) {
        missed.set(target, read.failure);
        continue;
      }

      const link = linkOf(read.success, written.workspace);

      if (link !== linkOf(written.place, written.workspace)) moved.set(target, link);
    }

    if (missed.size > 0) return Result.fail(missedLinksWords([...missed]));
    let checked = text;

    for (const { start, end, target } of [...links].reverse()) {
      const link = moved.get(target);
      const at = destinationAt(checked.slice(start, end), target);

      if (link === undefined || at === -1) continue;
      checked = `${checked.slice(0, start + at)}${link}${checked.slice(start + at + target.length)}`;
    }

    return Result.succeed(checked);
  });

type InputCheck = Effect.Effect<
  Result.Result<UnparsedWireValue, string>,
  StoreFailure,
  DatabaseServices
>;

export const linkCheckedInput = (
  sender: LinkSender,
  keys: ReadonlySet<string>,
  input: UnparsedWireValue,
): InputCheck =>
  Effect.gen(function* () {
    if (isWireArray(input)) {
      const items: WireValue[] = [];

      for (const item of input) {
        const checked = yield* linkCheckedInput(sender, keys, item);

        if (Result.isFailure(checked)) return checked;
        items.push(checked.success ?? null);
      }

      return Result.succeed(items);
    }

    if (!isRecord(input)) return Result.succeed(input);
    const fields: Record<string, WireValue> = {};

    for (const [key, value] of Object.entries(input)) {
      const checked =
        keys.has(key) && isWireString(value)
          ? yield* checkedLinks(sender, value)
          : yield* linkCheckedInput(sender, keys, value);

      if (Result.isFailure(checked)) return checked;
      fields[key] = checked.success ?? null;
    }

    return Result.succeed(fields);
  });
