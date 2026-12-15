import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { readVisibleAgentWorkspace } from "@repo/database/models/agent-store";
import { readAutomation } from "@repo/database/models/automation-store";
import { taskIdOfNumber } from "@repo/database/models/task-number-store";
import { readPageById } from "@repo/database/models/task-pages";
import { readTaskWorkspace } from "@repo/database/models/task-store";
import { isWorkspaceMember } from "@repo/database/models/workspace-store";
import {
  LINK_DESTINATION,
  type LinkDestination,
  linkOf,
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
import { missedLinksWords } from "./link-rule.js";
import { workspaceStepOf } from "./written-mentions.js";

const LINK_MISS = {
  TASK: "no task you can open has that id or key",
  PAGE: "no page of this workspace you can open has that id",
  AGENT: "no agent of this workspace has that id",
  PERSON: "no member of this workspace has that id",
  AUTOMATION: "no automation of this workspace you can open has that id",
} as const;

type LinkMiss = (typeof LINK_MISS)[keyof typeof LINK_MISS];

type PlaceRead = Effect.Effect<
  Result.Result<LinkDestination, LinkMiss>,
  StoreFailure,
  DatabaseServices
>;

type PagePlace = Extract<LinkDestination, { readonly kind: typeof LINK_DESTINATION.PAGE }>;

const isUuid = Schema.is(wireUuidSchema);

interface LinkSender {
  readonly userId: string;
  readonly workspaceId: string;
}

const pageRead = ({ userId, workspaceId }: LinkSender, place: PagePlace): PlaceRead =>
  Effect.gen(function* () {
    const { pageId } = place;

    if (!isUuid(pageId)) return Result.fail(LINK_MISS.PAGE);
    const found = yield* readPageById(userId, pageId, undefined);

    if (Option.isNone(found) || found.value.workspaceId !== workspaceId) {
      return Result.fail(LINK_MISS.PAGE);
    }

    const { home } = found.value;

    if (home === null) return Result.succeed(place);

    return Result.succeed(
      home.kind === PAGE_OWNER.TASK
        ? { kind: LINK_DESTINATION.PAGE, taskId: home.taskId, pageId }
        : { kind: LINK_DESTINATION.PAGE, agentId: home.agentId, pageId },
    );
  });

const taskIdRead = (
  { userId, workspaceId }: LinkSender,
  workspaceStep: string,
  place: LinkDestination,
  taskId: string,
) =>
  Effect.gen(function* () {
    const number = taskNumberOf(place);

    if (number !== undefined) {
      return Option.match(yield* taskIdOfNumber(userId, workspaceStep, number), {
        onNone: () => Result.fail(LINK_MISS.TASK),
        onSome: (found) => Result.succeed(found),
      });
    }

    if (!isUuid(taskId)) return Result.fail(LINK_MISS.TASK);
    const workspace = yield* readTaskWorkspace(userId, taskId);

    return Option.contains(workspace, workspaceId)
      ? Result.succeed(taskId)
      : Result.fail(LINK_MISS.TASK);
  });

const agentStands = ({ userId, workspaceId }: LinkSender, agentId: string) =>
  isUuid(agentId)
    ? Effect.map(readVisibleAgentWorkspace(userId, agentId), Option.contains(workspaceId))
    : Effect.succeed(false);

const automationStands = ({ userId, workspaceId }: LinkSender, automationId: string) =>
  isUuid(automationId)
    ? Effect.map(readAutomation(userId, automationId), (found) =>
        Option.exists(found, (automation) => automation.organizationId === workspaceId),
      )
    : Effect.succeed(false);

const placeRead = (sender: LinkSender, workspaceStep: string, place: LinkDestination): PlaceRead =>
  Effect.gen(function* () {
    if (place.kind === LINK_DESTINATION.PAGE) return yield* pageRead(sender, place);
    const writtenTaskId = "taskId" in place ? place.taskId : undefined;

    const taskId =
      writtenTaskId === undefined
        ? Result.succeed(undefined)
        : yield* taskIdRead(sender, workspaceStep, place, writtenTaskId);

    if (Result.isFailure(taskId)) return Result.fail(taskId.failure);
    const read = taskId.success === undefined ? place : withTaskId(place, taskId.success);

    if ("agentId" in read && !(yield* agentStands(sender, read.agentId))) {
      return Result.fail(LINK_MISS.AGENT);
    }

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

    return Result.succeed(read);
  });

export const checkedLinks = (
  sender: LinkSender,
  text: string,
): Effect.Effect<Result.Result<string, string>, StoreFailure, DatabaseServices> =>
  Effect.gen(function* () {
    const links = homeLinksIn(text);

    if (links.length === 0) return Result.succeed(text);
    const step = yield* workspaceStepOf(sender.userId, sender.workspaceId);
    const ownSteps = new Set([step, sender.workspaceId].map((each) => each.toLowerCase()));
    const moved = new Map<string, string>();
    const missed = new Map<string, LinkMiss>();

    for (const { target } of links) {
      const written = readLink(target);

      if (moved.has(target) || missed.has(target) || written === undefined) continue;

      if (!ownSteps.has(written.workspace.toLowerCase())) continue;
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

      if (link === undefined) continue;
      checked = `${checked.slice(0, start)}${checked.slice(start, end).replaceAll(target, link)}${checked.slice(end)}`;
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
