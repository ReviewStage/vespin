import { expect, it } from "vitest";
import type { HeldPicture } from "../use-attached-pictures.js";
import {
  applyRemoteDraft,
  clearRemoteDraft,
  followDraftsAccount,
  keepDraft,
  keepPictures,
  keptDraft,
  keptPictures,
  subscribeRemoteAgentDraft,
} from "./composer-drafts.js";

it("opens the next account's composers empty after the last account signs out", () => {
  const draft = { words: "Ship it once CI is green", laidFor: undefined };

  followDraftsAccount(true);
  keepDraft("agent-a", undefined, draft);
  keepDraft("manager-a", "thread-a", draft);

  const picture: HeldPicture = {
    id: "picture-a",
    file: { name: "Picture 1", mediaType: "image/png", data: "iVBORw0KGgo=" },
  };

  keepPictures("agent-a", undefined, [picture]);
  keepPictures("manager-a", "thread-a", [picture]);

  followDraftsAccount(false);
  followDraftsAccount(true);

  expect([keptDraft("agent-a", undefined), keptDraft("manager-a", "thread-a")]).toEqual([
    undefined,
    undefined,
  ]);
  expect([keptPictures("agent-a", undefined), keptPictures("manager-a", "thread-a")]).toEqual([
    [],
    [],
  ]);
});

it("preserves local pictures and notifies subscribers when remote drafts apply or clear", () => {
  followDraftsAccount(true);

  const picture: HeldPicture = {
    id: "picture-b",
    file: { name: "Picture 1", mediaType: "image/png", data: "iVBORw0KGgo=" },
  };

  keepPictures("agent-b", undefined, [picture]);

  const heard: string[] = [];
  const stop = subscribeRemoteAgentDraft("agent-b", undefined, (words) => heard.push(words));

  applyRemoteDraft("agent-b", undefined, "From desktop");
  expect(keptDraft("agent-b", undefined)?.words).toBe("From desktop [Picture 1] ");
  expect(keptPictures("agent-b", undefined)).toEqual([picture]);

  clearRemoteDraft("agent-b", undefined);
  expect(keptDraft("agent-b", undefined)?.words).toBe("[Picture 1] ");
  expect(keptPictures("agent-b", undefined)).toEqual([picture]);
  expect(heard).toEqual(["From desktop [Picture 1] ", "[Picture 1] "]);

  stop();
  followDraftsAccount(false);
});
