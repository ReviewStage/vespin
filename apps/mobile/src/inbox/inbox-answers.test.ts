import type { InboxDraftPlace } from "@repo/features/composer-draft-sync";
import { COMPOSER_DRAFT_PLACE, composerDraftPlaceKey } from "@repo/features/composer-draft-wire";
import { INBOX_STATUS, type InboxItem } from "@repo/features/inbox-wire";
import { beforeEach, expect, it } from "vitest";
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
  inboxAnswerOf,
  localInboxDraftsNow,
  placeThreadAsks,
  restoreKeptInboxDraft,
  restoreKeptInboxFiles,
} from "./inbox-answers.js";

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
