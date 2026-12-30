import type { AgentAttachment } from "@repo/features/agent-wire";
import { INBOX_STATUS, type InboxItem } from "@repo/features/inbox-wire";
import { expect, it } from "vitest";
import {
  composerDrafts,
  DRAFT_PLACE,
  type Draft,
  type DraftPlace,
  type DraftStorage,
  draftIn,
  EMPTY_DRAFT,
  encodeDraftPlace,
  type KeptDraftFiles,
  type StoredDraft,
} from "./composer-drafts.js";

const place: DraftPlace = { kind: DRAFT_PLACE.AGENT, taskId: null, agentId: "agent-a" };

const picture: AgentAttachment = {
  name: "Picture 1",
  mediaType: "image/png",
  data: "iVBORw0KGgo=",
};

const typed =
  (text: string) =>
  (was: Draft): Draft => ({ ...was, text });

function device() {
  let entries: readonly StoredDraft[] = [];
  const files = new Map<string, readonly KeptDraftFiles[]>();

  return {
    words: () => entries.map(({ accountId, text }) => [accountId, text]),
    files: (owner: string) => files.get(owner) ?? [],
    write: (next: readonly StoredDraft[]) => {
      entries = next;
    },
    storage: (
      wordsOutliveSignOut: boolean,
      reading: () => Promise<void> = async () => undefined,
    ): DraftStorage => ({
      words: {
        read: () => entries,
        write: (next) => {
          entries = next;

          return true;
        },
      },
      files: {
        keep: async (owner, kept) => {
          const others = (files.get(owner) ?? []).filter((each) => each.place !== kept.place);
          files.set(owner, kept.files.length === 0 ? others : [...others, kept]);

          return true;
        },
        read: async (owner) => {
          const read = files.get(owner) ?? [];
          await reading();

          return read;
        },
        forget: async (owner) => files.delete(owner),
        move: async () => true,
      },
      wordsOutliveSignOut,
      rest: () => ({ aim: () => undefined, stop: () => undefined }),
    }),
  };
}

const settled = () => new Promise((resolve) => setTimeout(resolve));

it.each([true, false])(
  "shows and changes none of an account's drafts from another account (words outlive sign-out: %s)",
  async (outlive) => {
    const kept = device();
    const drafts = composerDrafts(kept.storage(outlive));
    drafts.own({ id: "account-a" });
    drafts.update(place, () => ({ ...EMPTY_DRAFT, text: "Mine", attachments: [picture] }));

    drafts.own({ id: "account-b" });
    await settled();
    expect(drafts.drafts.state).toEqual([]);
    drafts.update(place, typed("Theirs"));
    drafts.drop(() => true);
    drafts.store();

    expect(kept.words()).toEqual(outlive ? [["account-a", "Mine"]] : []);
  },
);

it.each([
  { outlive: true, words: [["account-a", "Mine"]] },
  { outlive: false, words: [] },
])(
  "forgets an account's files at sign-out, and its words where they do not outlive it: $outlive",
  async ({ outlive, words }) => {
    const kept = device();
    const drafts = composerDrafts(kept.storage(outlive));
    drafts.own({ id: "account-a" });
    drafts.update(place, () => ({ ...EMPTY_DRAFT, text: "Mine", attachments: [picture] }));
    await settled();
    expect(kept.files("account-a")).toHaveLength(1);

    drafts.own(undefined);
    await settled();
    expect(drafts.drafts.state).toEqual([]);
    expect(kept.files("account-a")).toEqual([]);
    expect(kept.words()).toEqual(words);

    drafts.own({ id: "account-a" });
    expect(drafts.drafts.state.map((draft) => [draft.text, draft.attachments])).toEqual(
      words.map(([, text]) => [text, []]),
    );
  },
);

it("keeps an account's files where its sign-in was never opened", async () => {
  const kept = device();
  const drafts = composerDrafts(kept.storage(true));
  drafts.own({ id: "account-a" });
  drafts.update(place, () => ({ ...EMPTY_DRAFT, text: "Mine", attachments: [picture] }));
  await settled();

  drafts.own(undefined, { filesStay: true });
  await settled();
  expect(drafts.drafts.state).toEqual([]);

  drafts.own({ id: "account-b" });
  await settled();
  expect(drafts.drafts.state).toEqual([]);
  expect(kept.files("account-a")).toHaveLength(1);
});

it("has the last words stored before a closing page goes on, and starts the next one from them", () => {
  const kept = device();
  const drafts = composerDrafts(kept.storage(true));
  drafts.own({ id: "account-a" });
  drafts.update(place, typed("Ship it"));
  expect([kept.words(), drafts.rested.state]).toEqual([[], []]);

  drafts.store();
  expect(kept.words()).toEqual([["account-a", "Ship it"]]);
  expect(drafts.rested.state.map((draft) => draft.text)).toEqual(["Ship it"]);
  drafts.closed();

  const next = composerDrafts(kept.storage(true));
  next.own({ id: "account-a" });
  expect(draftIn(next.drafts.state, place).text).toBe("Ship it");
});

it("moves drafts kept under an address to the account the address turns out to be", () => {
  const kept = device();
  const drafts = composerDrafts(kept.storage(false));
  drafts.own({ email: "ada@example.com" });
  drafts.update(place, typed("Ship it"));
  drafts.own({ id: "account-a", email: "ada@example.com" });

  expect(draftIn(drafts.drafts.state, place).text).toBe("Ship it");
  expect(kept.words()).toEqual([["account-a", "Ship it"]]);
});

it("takes another window's words, but not over words typed here since", () => {
  const kept = device();
  const drafts = composerDrafts(kept.storage(true));
  const other: DraftPlace = { ...place, agentId: "agent-b" };
  drafts.own({ id: "account-a" });
  drafts.update(place, typed("Typed here"));
  kept.write([{ accountId: "account-a", place: other, text: "Typed there" }]);
  drafts.update(place, typed("Typed here, still"));
  drafts.store();

  expect(draftIn(drafts.drafts.state, other).text).toBe("Typed there");
  expect(kept.words()).toEqual([
    ["account-a", "Typed there"],
    ["account-a", "Typed here, still"],
  ]);
});

it("lays no files read late over a draft sent meanwhile", async () => {
  const kept = device();
  const before = composerDrafts(kept.storage(true));
  before.own({ id: "account-a" });
  before.update(place, () => ({ ...EMPTY_DRAFT, attachments: [picture] }));
  before.store();
  await settled();

  const reading = Promise.withResolvers<void>();

  const drafts = composerDrafts(kept.storage(true, () => reading.promise));
  drafts.own({ id: "account-a" });
  drafts.update(place, typed("Ship it"));
  drafts.update(place, () => EMPTY_DRAFT);
  reading.resolve();
  await settled();

  expect(drafts.drafts.state).toEqual([]);
});

it("folds an answer into its chat thread's draft at the later of their times, not at now", () => {
  const drafts = composerDrafts(device().storage(false));

  const item: InboxItem = {
    id: "item-a",
    agentId: "agent-a",
    key: "deploy",
    revision: 1,
    version: 1,
    title: "Deploy now?",
    needsReply: true,
    status: INBOX_STATUS.OPEN,
    chatThread: "thread-a",
    postedAt: 1,
    updatedAt: 1,
  };

  drafts.own({ id: "account-a" });
  drafts.update(
    { kind: DRAFT_PLACE.INBOX, taskId: null, agentId: "agent-a", itemId: "item-a" },
    () => ({ ...EMPTY_DRAFT, text: "After lunch", updatedAt: 5 }),
  );
  drafts.update({ ...place, thread: "thread-a" }, () => ({
    ...EMPTY_DRAFT,
    text: "Yes",
    updatedAt: 3,
  }));
  drafts.foldAsks([item]);

  expect(drafts.drafts.state).toMatchObject([
    { place: { thread: "thread-a" }, text: "Yes\nAfter lunch", updatedAt: 5 },
  ]);
});

it("lets the draft with the oldest time go past the cap, whatever order they were stored in", () => {
  const drafts = composerDrafts(device().storage(false));
  drafts.own({ id: "account-a" });

  for (const at of [...Array.from({ length: 199 }, (_, index) => index + 2), 1, 201]) {
    drafts.update({ ...place, agentId: `agent-${String(at)}` }, () => ({
      ...EMPTY_DRAFT,
      text: "Kept",
      updatedAt: at,
    }));
    drafts.store();
  }

  const times = drafts.drafts.state.map((draft) => draft.updatedAt);
  expect(times).toHaveLength(200);
  expect(times).not.toContain(1);
});

it("shows an account its kept files where another account's could not be kept", async () => {
  const kept = device();
  const storage = kept.storage(true);

  const drafts = composerDrafts({
    ...storage,
    files: {
      ...storage.files,
      keep: async (owner, entry) =>
        owner === "account-a" ? false : storage.files.keep(owner, entry),
    },
  });

  await storage.files.keep("account-b", {
    place: encodeDraftPlace(place),
    alone: true,
    files: [picture],
  });
  drafts.own({ id: "account-a" });
  drafts.update(place, () => ({ ...EMPTY_DRAFT, attachments: [picture] }));
  await settled();
  drafts.own({ id: "account-b" });
  await settled();

  expect(draftIn(drafts.drafts.state, place).attachments).toEqual([picture]);
});
