import { inboxRowOf } from "@repo/features/inbox-digest";
import { inboxFeedEntries } from "@repo/features/inbox-feed-model";
import { INBOX_STATUS } from "@repo/features/inbox-wire";
import { HELD_STANDING } from "@repo/host/held-read";
import { heldValue, useHeldValue } from "@repo/ui-native/held-value";
import { act, createElement, Fragment, useContext } from "react";
import { create } from "react-test-renderer";
import { afterEach, expect, it, vi } from "vitest";
import {
  type FeedEntriesRead,
  SharedFeedContext,
  SharedFeedProvider,
  useSharedFeedAnswer,
  useSharedFeedOf,
} from "./shared-feed.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

function entriesOf(...ids: readonly string[]): FeedEntriesRead["entries"] {
  return inboxFeedEntries({
    groups: [
      {
        holder: {
          agent: {
            id: "agent",
            name: "Agent",
            model: "model",
            workspaceId: "workspace",
            repository: null,
          },
        },
        items: ids.map((id) =>
          inboxRowOf({
            id,
            agentId: "agent",
            key: id,
            revision: 1,
            version: 1,
            title: id,
            needsReply: true,
            status: INBOX_STATUS.OPEN,
            postedAt: 1,
            updatedAt: 1,
          }),
        ),
      },
    ],
    threads: [],
    agents: [],
    readerId: undefined,
    now: 1,
    managerId: undefined,
  });
}

const FIRST: FeedEntriesRead = {
  entries: entriesOf("one"),
  groupsRead: true,
  threads: HELD_STANDING.LIVE,
  retryThreads: () => undefined,
  readerId: "ada",
  workspaceId: "workspace",
  onAtEnd: undefined,
  retryOlder: undefined,
};

const countOf = (entries: FeedEntriesRead["entries"]) => ({ count: entries.length });

it("moves the feed without a new context value, redrawing only who reads what moved", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const source = heldValue(FIRST);
  const contexts: unknown[] = [];
  const entries: FeedEntriesRead["entries"][] = [];
  const standings: unknown[] = [];
  const counts: unknown[] = [];
  let bystander = 0;

  function Bystander() {
    bystander += 1;

    return null;
  }

  function ContextReader() {
    contexts.push(useContext(SharedFeedContext));

    return null;
  }

  function EntriesReader() {
    entries.push(useSharedFeedOf((feed) => feed.entries));

    return null;
  }

  function StandingReader() {
    standings.push(useSharedFeedOf((feed) => feed.threads));

    return null;
  }

  function CountReader() {
    counts.push(useSharedFeedAnswer(countOf));

    return null;
  }

  const root = await act(async () =>
    create(
      createElement(
        SharedFeedProvider,
        { useFeed: () => useHeldValue(source) },
        createElement(
          Fragment,
          null,
          [Bystander, ContextReader, EntriesReader, StandingReader, CountReader].map((Reader) =>
            createElement(Reader, { key: Reader.name }),
          ),
        ),
      ),
    ),
  );

  expect(entries).toEqual([FIRST.entries]);
  expect(counts).toEqual([{ count: 1 }]);

  const swapped = { ...FIRST, entries: entriesOf("two") };
  await act(async () => source.set(swapped));
  expect(entries).toEqual([FIRST.entries, swapped.entries]);
  expect(counts).toEqual([{ count: 1 }]);

  const grown = { ...FIRST, entries: entriesOf("two", "three") };
  await act(async () => source.set(grown));
  expect(entries.at(-1)).toBe(grown.entries);
  expect(counts).toEqual([{ count: 1 }, { count: 2 }]);

  expect(contexts).toHaveLength(1);
  expect(standings).toEqual([HELD_STANDING.LIVE]);
  expect(bystander).toBe(1);

  await act(async () => root.unmount());
});
