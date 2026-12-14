import { expect, it } from "vitest";
import type { HeldPicture } from "../use-attached-pictures.js";
import {
  applyRemoteDraft,
  clearRemoteDraft,
  clearSentAgentDraft,
  discardAgentDraft,
  followDraftsAccount,
  keepDraft,
  keepPictures,
  keptDraft,
  keptPictures,
  localAgentDrafts,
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

it("lists local agent and thread drafts and records discarded keys", () => {
  followDraftsAccount(true);
  keepDraft("agent-c", undefined, { words: "Check metrics", laidFor: undefined });
  keepDraft("manager-c", "thread-1", { words: "Follow up on deploy", laidFor: undefined });

  const listed = localAgentDrafts().drafts.map((d) => [d.placeKey, d.text]);
  expect(listed).toEqual([
    ["agent:agent-c", "Check metrics"],
    ["agent:manager-c:thread-1", "Follow up on deploy"],
  ]);

  discardAgentDraft("agent-c", undefined);
  expect(localAgentDrafts().drafts.map((d) => d.placeKey)).toEqual(["agent:manager-c:thread-1"]);
  expect(localAgentDrafts().cleared.has("agent:agent-c")).toBe(true);
  expect(keptDraft("agent-c", undefined)).toBeUndefined();

  clearSentAgentDraft("manager-c", "thread-1");
  expect(localAgentDrafts().drafts).toEqual([]);
  expect(localAgentDrafts().cleared.has("agent:manager-c:thread-1")).toBe(true);

  followDraftsAccount(false);
});

it("keeps remote draft timestamps untouched when re-keeping identical words on mount", () => {
  followDraftsAccount(true);
  applyRemoteDraft("agent-d", undefined, "From desktop");

  const before = localAgentDrafts().drafts.find((d) => d.placeKey === "agent:agent-d")?.updatedAt;
  keepDraft("agent-d", undefined, { words: "From desktop", laidFor: undefined });
  const after = localAgentDrafts().drafts.find((d) => d.placeKey === "agent:agent-d")?.updatedAt;

  expect(before).toBe(0);
  expect(after).toBe(0);

  followDraftsAccount(false);
});
