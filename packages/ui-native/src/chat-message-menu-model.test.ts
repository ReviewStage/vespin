import { RAW_TEXT_WORDS } from "@repo/features/raw-text";
import { expect, test } from "vitest";
import { chatMessageActs } from "./chat-message-menu-model.js";

const act = () => undefined;

test("View raw text stands last among a message's acts, and only where it is offered", () => {
  const offered = chatMessageActs({ edit: act, markUnread: act, resolve: act, raw: act });
  const plain = chatMessageActs({ edit: act, markUnread: act, resolve: act });

  expect(offered.at(-1)?.label).toBe(RAW_TEXT_WORDS.VIEW);
  expect(offered.slice(0, -1)).toEqual(plain);
});
