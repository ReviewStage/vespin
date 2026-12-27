import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import type { Agent } from "@repo/database/models/agent-store";
import { taskIdOfNumber } from "@repo/database/models/task-number-store";
import { readPageById } from "@repo/database/models/task-pages";
import { pageOfPlace, readLink } from "@repo/features/link-grammar";
import { insideCode } from "@repo/features/mention-link";
import { PAGE_OWNER, type PageOwner } from "@repo/features/page-wire";
import { taskNumberIn } from "@repo/features/workspace-key";
import { Effect, Option } from "effect";
import {
  agentViewer,
  answerableTaskIds,
  publicOrOwnAgentIds,
  sharedAbroad,
} from "../agents/answer-reach.js";
import { logStoreFailure } from "../http/store-failure.js";
import { type LinkedPage, mintPageShareLink, PageLinks } from "./page-links.js";

const WEB_ADDRESS = /https?:\/\/[^\s<>()[\]"'`|]*[^\s<>()[\]"'`|.,;:!?]/gu;

export interface PageSharer {
  readonly manager: Agent;
  readonly organizationId: string;
  readonly sharedAt: number;
}

interface NamedPage {
  readonly pageId: string;
  readonly owner: PageOwner;
}

const ownerNamed = (userId: string, address: string) =>
  Effect.gen(function* (): Effect.fn.Return<
    Option.Option<NamedPage>,
    StoreFailure,
    DatabaseServices
  > {
    const read = readLink(address);
    const place = pageOfPlace(read?.place);

    if (read === undefined || place === undefined) return Option.none<NamedPage>();
    const { workspace } = read;

    if ("agentId" in place) {
      return Option.some({
        pageId: place.pageId,
        owner: { kind: PAGE_OWNER.AGENT, agentId: place.agentId },
      });
    }

    const number = taskNumberIn(place.taskId);

    const taskId =
      number === undefined
        ? Option.some(place.taskId)
        : yield* taskIdOfNumber(yield* memberDb(userId), workspace, number);

    return Option.map(
      taskId,
      (id): NamedPage => ({ pageId: place.pageId, owner: { kind: PAGE_OWNER.TASK, taskId: id } }),
    );
  });

const sameOwner = (one: PageOwner, other: PageOwner) =>
  one.kind === PAGE_OWNER.TASK
    ? other.kind === PAGE_OWNER.TASK && one.taskId === other.taskId
    : other.kind === PAGE_OWNER.AGENT && one.agentId === other.agentId;

const sharedPageOf = ({ manager, organizationId, sharedAt }: PageSharer, address: string) =>
  Effect.gen(function* () {
    const { userId } = manager;
    const viewer = sharedAbroad(agentViewer(manager));

    if (viewer.side.privateManagerId !== null) return Option.none<LinkedPage>();
    const named = yield* ownerNamed(userId, address);

    if (Option.isNone(named)) return Option.none<LinkedPage>();
    const { pageId, owner } = named.value;
    let found = yield* readPageById(yield* memberDb(userId), pageId, undefined);

    while (Option.isSome(found) && found.value.page.at > sharedAt && found.value.page.version > 1) {
      found = yield* readPageById(yield* memberDb(userId), pageId, found.value.page.version - 1);
    }

    if (Option.isNone(found)) return Option.none<LinkedPage>();
    const { workspaceId, home, page } = found.value;

    if (workspaceId !== organizationId || home === null || !sameOwner(home, owner)) {
      return Option.none<LinkedPage>();
    }

    if (page.at > sharedAt) return Option.none<LinkedPage>();

    if (home.kind === PAGE_OWNER.TASK) {
      const reached = yield* answerableTaskIds(viewer, [home.taskId]);

      if (!reached.has(home.taskId)) return Option.none<LinkedPage>();
    } else {
      const reached = yield* publicOrOwnAgentIds(viewer, [home.agentId]);

      if (!reached.has(home.agentId)) return Option.none<LinkedPage>();
    }

    return Option.some<LinkedPage>({ userId, owner: home, pageId: page.id, version: page.version });
  }).pipe(
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => Option.none<LinkedPage>()),
  );

export function withSharedPageLinks(
  sharer: PageSharer,
  text: string,
): Effect.Effect<string, never, DatabaseServices> {
  return Effect.gen(function* () {
    const links = yield* Effect.serviceOption(PageLinks);
    const sandbox = Option.getOrUndefined(links)?.sandbox;

    if (sandbox === undefined) return text;
    const shared = new Map<string, string | undefined>();
    let out = "";
    let at = 0;

    for (const match of text.matchAll(WEB_ADDRESS)) {
      const [address] = match;

      if (insideCode(text, match.index)) continue;

      if (!shared.has(address)) {
        const page = yield* sharedPageOf(sharer, address);

        shared.set(
          address,
          Option.isSome(page) ? mintPageShareLink(sandbox, page.value) : undefined,
        );
      }

      const link = shared.get(address);

      if (link === undefined) continue;
      out += text.slice(at, match.index) + link;
      at = match.index + address.length;
    }

    return out + text.slice(at);
  });
}
