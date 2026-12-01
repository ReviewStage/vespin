// composer-drafts.test.ts -- an agent's unsent words, and the pictures held in a thread's box, never outlive the account that typed them.

import { expect, it } from "vitest";
import {
  followDraftsAccount,
  keepDraft,
  keepThreadPictures,
  keptDraft,
  keptThreadPictures,
} from "./composer-drafts.js";

it("opens the next account's composers empty after the last account signs out", () => {
  const draft = { words: "Ship it once CI is green", laidFor: undefined };

  followDraftsAccount(true);
  keepDraft("agent-a", undefined, draft);
  keepDraft("manager-a", "thread-a", draft);
  keepThreadPictures("manager-a", "thread-a", [
    { id: "picture-a", file: { name: "Picture 1", mediaType: "image/png", data: "iVBORw0KGgo=" } },
  ]);

  followDraftsAccount(false);
  followDraftsAccount(true);

  expect([keptDraft("agent-a", undefined), keptDraft("manager-a", "thread-a")]).toEqual([
    undefined,
    undefined,
  ]);
  expect(keptThreadPictures("manager-a", "thread-a")).toEqual([]);
});
