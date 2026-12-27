import type { InboxDraftPlace } from "@repo/features/composer-draft-sync";
import { COMPOSER_DRAFT_PLACE, composerDraftPlaceKey } from "@repo/features/composer-draft-wire";
import { INBOX_STATUS, type InboxItem } from "@repo/features/inbox-wire";
import { useHeldValue } from "@repo/ui-native/held-value";
import { act, createElement } from "react";
import { AppState, type AppStateStatus } from "react-native";
import { create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { clearAgentDrafts, keptDraft, keptPictures } from "../agents/composer-drafts.js";
import {
  type KeptDraftFiles,
  type KeptDraftWords,
  type KeptStore,
  keepDraftsIn,
  NO_DRAFT_STORES,
} from "../kept-draft-files.js";
import {
  clearInboxAnswers,
  holdDraft,
  inboxAnswerOf,
  localInboxDraftsNow,
  ownAnswerHeld,
  placeThreadAsks,
  restoreKeptInboxDraft,
  restoreKeptInboxFiles,
} from "./inbox-answers.js";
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
    read: () => [...held.values()],
    forget: () => held.clear(),
  };
}

beforeEach(() => {
  keepDraftsIn(NO_DRAFT_STORES);
  clearInboxAnswers();
  clearAgentDrafts();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function draftComposer() {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  const persisted = heldStore<KeptDraftWords>();
  keepDraftsIn({ ...NO_DRAFT_STORES, words: persisted });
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
    const held = ownAnswerHeld(itemId);
    const shared = useHeldValue(held, (answer) => answer.draft.note);
    composer = useDraftNote(itemId, shared, (note) =>
      holdDraft(held, { ...place, itemId }, (answer, revision) => ({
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
  expect(inboxAnswerOf(item.id).draft.note).toBe("");
  expect(composer.persisted.read()).toEqual([]);

  await act(async () => vi.advanceTimersByTime(200));
  await act(async () => restoreKeptInboxFiles(place, [file], 5, pictureOf));
  const noteWithFile = inboxAnswerOf(item.id).draft.note;
  await composer.type("reply");
  await act(async () => vi.advanceTimersByTime(200));
  expect(inboxAnswerOf(item.id).draft.note).toBe(noteWithFile);

  await act(async () => vi.runAllTimers());
  expect(inboxAnswerOf(item.id).draft).toMatchObject({ note: "reply", attachments: [file] });
  expect(composer.persisted.read()).toMatchObject([{ text: "reply" }]);
  await composer.unmount();
});

it("keeps an externally restored note instead of publishing pending text over it", async () => {
  const composer = await draftComposer();

  await composer.type("r");
  await act(async () => restoreKeptInboxDraft(place, words, pictureOf));
  expect(composer.note()).toBe(words.text);

  await act(async () => vi.advanceTimersByTime(250));
  expect(inboxAnswerOf(item.id).draft.note).toBe(words.text);
  expect(composer.note()).toBe(words.text);
  await composer.unmount();
});

it("publishes pending text to its original item when the composer switches items", async () => {
  const composer = await draftComposer();
  const other = "other-item";

  await composer.type("reply");
  await composer.switchItem(other);
  expect(inboxAnswerOf(item.id).draft.note).toBe("reply");
  expect(inboxAnswerOf(other).draft.note).toBe("");
  expect(composer.note()).toBe("");
  await composer.unmount();
});

it.each(["blur", "background", "unmount"] as const)(
  "publishes a pending note on %s",
  async (event) => {
    const composer = await draftComposer();

    await composer.type("reply");
    await composer[event]();
    expect(inboxAnswerOf(item.id).draft.note).toBe("reply");
    expect(composer.persisted.read()).toMatchObject([{ text: "reply" }]);

    if (event !== "unmount") await composer.unmount();
  },
);

it("publishes the words taken for send rather than the emptied field, and saves a later clear", async () => {
  const composer = await draftComposer();

  await composer.type("reply");
  await composer.type("");
  await composer.send("reply");
  expect(composer.persisted.read()).toMatchObject([{ text: "reply" }]);

  await composer.type("");
  await composer.blur();
  expect(inboxAnswerOf(item.id).draft.note).toBe("");
  expect(composer.persisted.read()).toEqual([]);
  await composer.unmount();
});

it.each([
  { order: "before", listedFirst: true },
  { order: "after", listedFirst: false },
])(
  "moves a kept draft and its files into the chat thread when the item is listed $order they are restored",
  ({ listedFirst }) => {
    if (listedFirst) placeThreadAsks([item], pictureOf);
    restoreKeptInboxDraft(place, words, pictureOf);
    restoreKeptInboxFiles(place, [file], 5, pictureOf);

    if (!listedFirst) placeThreadAsks([item], pictureOf);

    expect(keptDraft(item.agentId, "thread-a")?.words).toContain("After lunch");
    expect(keptPictures(item.agentId, "thread-a").map((picture) => picture.file)).toEqual([file]);
    expect(localInboxDraftsNow()).toEqual([]);
  },
);

it("leaves nothing of an answer, on screen or on the device, once the account's answers are cleared", () => {
  const kept = {
    words: heldStore<KeptDraftWords>(),
    files: heldStore<KeptDraftFiles>(),
    undelivered: NO_DRAFT_STORES.undelivered,
  };

  keepDraftsIn(kept);
  restoreKeptInboxDraft(place, words, pictureOf);
  restoreKeptInboxFiles(place, [file], 5, pictureOf);
  kept.files.write(composerDraftPlaceKey(place), { place, files: [file], updatedAt: 5 });

  expect(localInboxDraftsNow()).toMatchObject([{ attachmentCount: 1, updatedAt: 5 }]);
  expect(kept.words.held.size).toBe(1);

  clearInboxAnswers();

  expect(localInboxDraftsNow()).toEqual([]);
  expect(inboxAnswerOf(item.id).draft).toMatchObject({ note: "", attachments: [] });
  expect(kept.words.held.size).toBe(0);
  expect(kept.files.held.size).toBe(0);
});
