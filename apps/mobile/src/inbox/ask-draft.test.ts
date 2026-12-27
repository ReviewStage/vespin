import { EMPTY_INBOX_DRAFT } from "@repo/features/inbox-draft";
import { INBOX_STATUS, type InboxItem } from "@repo/features/inbox-wire";
import { heldValue } from "@repo/ui-native/held-value";
import { expect, it } from "vitest";
import { keptDraft } from "../agents/composer-drafts.js";
import { askHeldOf } from "./ask-draft.js";

it("keeps an answer in the chat thread's draft before and after its item is first drawn", () => {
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

  const own = heldValue({ draft: EMPTY_INBOX_DRAFT });

  const pictureOf = () => {
    throw new Error("This answer holds no pictures.");
  };

  const answer = (note: string) => {
    const held = askHeldOf(own, { ...item }, pictureOf);
    held.set({ draft: { ...held.read().draft, note } });
  };

  const drawn = () => askHeldOf(own, { ...item }, pictureOf).read().draft.note;

  answer("Yes");

  expect(keptDraft(item.agentId, "thread-a")?.words).toBe("Yes");
  expect(own.read().draft).toEqual(EMPTY_INBOX_DRAFT);
  expect(drawn()).toBe("Yes");

  answer("Yes, after lunch");

  expect(keptDraft(item.agentId, "thread-a")?.words).toBe("Yes, after lunch");
  expect(own.read().draft).toEqual(EMPTY_INBOX_DRAFT);
  expect(drawn()).toBe("Yes, after lunch");
});
