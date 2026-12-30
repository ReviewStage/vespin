import type { InboxDraftPlace } from "@repo/features/composer-draft-sync";
import { COMPOSER_DRAFT_PLACE, composerDraftPlaceKey } from "@repo/features/composer-draft-wire";
import { INBOX_STATUS, type InboxItem } from "@repo/features/inbox-wire";
import { act, createElement } from "react";
import { AppState, type AppStateStatus } from "react-native";
import { create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  agentDraftPlace,
  editDraft,
  foldThreadAsks,
  followDraftsAccount,
  forgetDraftsAccount,
  keptDraft,
  keptPictures,
  restoreDrafts,
} from "../agents/composer-drafts.js";
import {
  type KeptDraftFiles,
  type KeptDraftWords,
  type KeptStore,
  NO_DRAFT_STORES,
} from "../kept-draft-files.js";
import { holdDraft, inboxAnswerOf, localInboxDraftsNow, useInboxDraft } from "./inbox-answers.js";
import { useDraftNote } from "./use-draft-note.js";

const item: InboxItem = {
  id: "5b0c4c0e-6a57-4c0c-9d53-0a4c3a1f7e01",
  agentId: "5b0c4c0e-6a57-4c0c-9d53-0a4c3a1f7e02",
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

const { chatThread: _thread, ...plain } = item;

const place: InboxDraftPlace = {
  kind: COMPOSER_DRAFT_PLACE.INBOX,
  taskId: null,
  agentId: item.agentId,
  itemId: item.id,
};

const words: KeptDraftWords = { place, text: "After lunch", choices: [], values: [], updatedAt: 5 };

const file = { name: "Picture 1", mediaType: "image/png", data: "iVBORw0KGgo=" } as const;

const pictureOf = (each: KeptDraftFiles["files"][number]) => ({ id: each.name, file: each });

function heldStore<Kept>(): KeptStore<Kept> & { readonly held: ReadonlyMap<string, Kept> } {
  const held = new Map<string, Kept>();

  return {
    held,
    write: (key, kept) => {
      if (kept === undefined) held.delete(key);
      else held.set(key, kept);
    },
    read: async () => [...held.values()],
    forget: () => held.clear(),
  };
}

beforeEach(() => {
  followDraftsAccount("account-a", NO_DRAFT_STORES);
});

afterEach(() => {
  forgetDraftsAccount();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function draftComposer() {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  const persisted = heldStore<KeptDraftWords>();
  followDraftsAccount("account-b", { ...NO_DRAFT_STORES, words: persisted });
  let composer: ReturnType<typeof useDraftNote> | undefined;
  let appStateChanged: ((state: AppStateStatus) => void) | undefined;
  let mounted: ReactTestRenderer | undefined;

  vi.spyOn(AppState, "addEventListener").mockImplementation((event, listener) => {
    if (event === "change") appStateChanged = listener;

    return {
      remove: () => {
        appStateChanged = undefined;
      },
    };
  });

  function Composer({ itemId }: { readonly itemId: string }) {
    const asked = { ...plain, id: itemId };
    const shared = useInboxDraft(asked).note;
    composer = useDraftNote(itemId, shared, (note) =>
      holdDraft(asked, { ...place, itemId }, (answer, revision) => ({
        answer: { ...answer, draft: { ...answer.draft, note } },
        revision,
      })),
    );

    return null;
  }

  await act(async () => {
    mounted = create(createElement(Composer, { itemId: item.id }));
  });

  return {
    persisted,
    note: () => composer?.note,
    type: (note: string) => act(async () => composer?.onNote(note)),
    blur: () => act(async () => composer?.flush()),
    send: (typed: string) => act(async () => composer?.flush(typed)),
    background: () => act(async () => appStateChanged?.("background")),
    switchItem: (itemId: string) =>
      act(async () => mounted?.update(createElement(Composer, { itemId }))),
    unmount: () => act(async () => mounted?.unmount()),
  };
}

it("shows words immediately and publishes only the latest note after typing pauses", async () => {
  const composer = await draftComposer();

  await composer.type("r");
  expect(composer.note()).toBe("r");
  expect(inboxAnswerOf(plain).draft.note).toBe("");
  expect([...composer.persisted.held.values()]).toEqual([]);

  await act(async () => vi.advanceTimersByTime(200));
  await act(async () =>
    editDraft(place, (was) => ({ ...was, text: "[Picture 1] ", attachments: [file] })),
  );
  const noteWithFile = inboxAnswerOf(plain).draft.note;
  await composer.type("reply");
  await act(async () => vi.advanceTimersByTime(200));
  expect(inboxAnswerOf(plain).draft.note).toBe(noteWithFile);

  await act(async () => vi.runAllTimers());
  expect(inboxAnswerOf(plain).draft).toMatchObject({ note: "reply", attachments: [file] });
  expect([...composer.persisted.held.values()]).toMatchObject([{ text: "reply" }]);
  await composer.unmount();
});

it("keeps a note changed elsewhere instead of publishing pending text over it", async () => {
  const composer = await draftComposer();

  await composer.type("r");
  await act(async () => editDraft(place, (was) => ({ ...was, text: words.text })));
  expect(composer.note()).toBe(words.text);

  await act(async () => vi.advanceTimersByTime(250));
  expect(inboxAnswerOf(plain).draft.note).toBe(words.text);
  expect(composer.note()).toBe(words.text);
  await composer.unmount();
});

it("publishes pending text to its original item when the composer switches items", async () => {
  const composer = await draftComposer();
  const other = "other-item";

  await composer.type("reply");
  await composer.switchItem(other);
  expect(inboxAnswerOf(plain).draft.note).toBe("reply");
  expect(inboxAnswerOf({ ...plain, id: other }).draft.note).toBe("");
  expect(composer.note()).toBe("");
  await composer.unmount();
});

it.each(["blur", "background", "unmount"] as const)(
  "publishes a pending note on %s",
  async (event) => {
    const composer = await draftComposer();

    await composer.type("reply");
    await composer[event]();
    expect(inboxAnswerOf(plain).draft.note).toBe("reply");
    expect([...composer.persisted.held.values()]).toMatchObject([{ text: "reply" }]);

    if (event !== "unmount") await composer.unmount();
  },
);

it("publishes the words taken for send rather than the emptied field, and saves a later clear", async () => {
  const composer = await draftComposer();

  await composer.type("reply");
  await composer.type("");
  await composer.send("reply");
  expect([...composer.persisted.held.values()]).toMatchObject([{ text: "reply" }]);

  await composer.type("");
  await composer.blur();
  expect(inboxAnswerOf(plain).draft.note).toBe("");
  expect([...composer.persisted.held.values()]).toEqual([]);
  await composer.unmount();
});

function deviceHolding() {
  const kept = {
    words: heldStore<KeptDraftWords>(),
    files: heldStore<KeptDraftFiles>(),
    undelivered: NO_DRAFT_STORES.undelivered,
  };

  kept.words.write(composerDraftPlaceKey(place), words);
  kept.files.write(composerDraftPlaceKey(place), { place, files: [file], updatedAt: 5 });

  return kept;
}

it("moves a kept draft and its files into the chat thread its item stands in", async () => {
  const kept = deviceHolding();
  followDraftsAccount("account-c", kept);
  await restoreDrafts(kept, () => Promise.resolve());
  foldThreadAsks([item]);

  expect(keptDraft(item.agentId, "thread-a")?.words).toContain("After lunch");
  expect(keptPictures(item.agentId, "thread-a", pictureOf).map((picture) => picture.file)).toEqual([
    file,
  ]);
  expect(localInboxDraftsNow()).toEqual([]);
  expect([...kept.words.held.values()]).toMatchObject([
    { place: { thread: "thread-a" }, updatedAt: 5 },
  ]);
  expect([...kept.files.held.values()]).toMatchObject([{ place: { thread: "thread-a" } }]);
});

it("keeps one draft per item, whichever task it is answered from", async () => {
  const kept = deviceHolding();
  followDraftsAccount("account-e", kept);
  await restoreDrafts(kept, () => Promise.resolve());
  editDraft({ ...place, taskId: "task-a" }, (was) => ({ ...was, text: "Tonight [Picture 1] " }));

  expect(localInboxDraftsNow()).toMatchObject([{ text: "Tonight [Picture 1] " }]);
  expect(kept.words.held.size).toBe(1);
});

it("leaves nothing of an answer, on screen or on the device, once the account signs out", async () => {
  const kept = deviceHolding();
  followDraftsAccount("account-d", kept);
  await restoreDrafts(kept, () => Promise.resolve());
  expect(localInboxDraftsNow()).toMatchObject([{ attachmentCount: 1, updatedAt: 5 }]);

  forgetDraftsAccount();

  expect(localInboxDraftsNow()).toEqual([]);
  expect(inboxAnswerOf(plain).draft).toMatchObject({ note: "", attachments: [] });
  expect([kept.words.held.size, kept.files.held.size]).toEqual([0, 0]);
});

it("answers a chat thread's ask in the thread's own draft, its picks standing only at the ask's revision", () => {
  holdDraft(item, { ...agentDraftPlace(item.agentId, undefined), thread: "thread-a" }, (was) => ({
    answer: { ...was, draft: { ...was.draft, note: "Yes", choices: ["Friday"] } },
    revision: 1,
  }));

  expect(keptDraft(item.agentId, "thread-a")?.words).toBe("Yes");
  expect(inboxAnswerOf(item).draft).toMatchObject({ note: "Yes", choices: ["Friday"] });
  expect(inboxAnswerOf({ ...item, revision: 2 }).draft).toMatchObject({ note: "Yes", choices: [] });
  expect(inboxAnswerOf({ ...item, status: INBOX_STATUS.ANSWERED }).draft.choices).toEqual([]);
});

it("leaves picks made on a newer revision alone when an older one's send only changes its note", () => {
  const thread = { ...agentDraftPlace(item.agentId, undefined), thread: "thread-a" };
  const newer = { ...item, revision: 2 };

  holdDraft(newer, thread, (was) => ({
    answer: { ...was, draft: { ...was.draft, note: "Yes", choices: ["Friday"] } },
    revision: 2,
  }));
  holdDraft(item, thread, (was) => ({ answer: { ...was, note: "Not resolved." }, revision: 1 }));

  expect(inboxAnswerOf(newer)).toMatchObject({
    note: "Not resolved.",
    draft: { note: "Yes", choices: ["Friday"] },
  });
});
