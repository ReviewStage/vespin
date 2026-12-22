import { COMPOSER_DRAFT_PLACE, composerDraftPlaceKey } from "@repo/features/composer-draft-wire";
import { INBOX_STATUS } from "@repo/features/inbox-wire";
import { expect, it, vi } from "vitest";
import {
  type DraftFilesKeeper,
  forgetKeptUndeliveredFiles,
  type KeptDraftFiles,
  type KeptUndeliveredFiles,
  keepDraftFilesWith,
  keepUndeliveredFiles,
  keepUndeliveredFilesWith,
  readKeptUndeliveredFiles,
  stopKeepingUndeliveredFiles,
  type UndeliveredFilesKeeper,
} from "../kept-draft-files.js";
import type { HeldPicture } from "../use-attached-pictures.js";
import {
  applyRemoteDraft,
  applyRemotePicks,
  clearRemoteDraft,
  clearSentAgentDraft,
  discardAgentDraft,
  followDraftsAccount,
  keepDraft,
  keepPicks,
  keepPictures,
  keptDraft,
  keptPicks,
  keptPictures,
  lapseThreadPicks,
  localAgentDrafts,
  localDraftAgents,
  standingPicks,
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

it("keeps local pictures under remote words, lays in another device's, and lets a remote clear take them", () => {
  followDraftsAccount(true);

  const picture: HeldPicture = {
    id: "picture-b",
    file: { name: "Picture 1", mediaType: "image/png", data: "iVBORw0KGgo=" },
  };

  const fromPhone: HeldPicture = {
    id: "picture-phone",
    file: { name: "Picture 2", mediaType: "image/png", data: "cGhvbmU=" },
  };

  keepPictures("agent-b", undefined, [picture]);

  const heard: Array<readonly [string, readonly HeldPicture[] | undefined]> = [];

  const stop = subscribeRemoteAgentDraft("agent-b", undefined, (words, pictures) =>
    heard.push([words, pictures]),
  );

  applyRemoteDraft("agent-b", undefined, "From desktop");
  expect(keptDraft("agent-b", undefined)?.words).toBe("From desktop [Picture 1] ");
  expect(keptPictures("agent-b", undefined)).toEqual([picture]);

  applyRemoteDraft("agent-b", undefined, "From desktop [Picture 1] [Picture 2] ", [
    { id: "fresh", file: picture.file },
    fromPhone,
  ]);
  expect(keptPictures("agent-b", undefined)).toEqual([picture, fromPhone]);

  clearRemoteDraft("agent-b", undefined);
  expect(keptDraft("agent-b", undefined)).toBeUndefined();
  expect(keptPictures("agent-b", undefined)).toEqual([]);

  expect(heard).toEqual([
    ["From desktop [Picture 1] ", undefined],
    ["From desktop [Picture 1] [Picture 2] ", [picture, fromPhone]],
    ["", []],
  ]);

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

it("holds a thread ask's picks beside the thread's words as one draft, gone with a send or a remote clear", () => {
  followDraftsAccount(true);
  keepDraft("manager-f", "thread-1", { words: "Ship it Friday", laidFor: undefined });
  keepPicks("manager-f", "thread-1", {
    picks: { choices: ["Friday"], values: [] },
    revision: 2,
  });

  expect(
    localAgentDrafts().drafts.map(({ placeKey, text, choices, revision }) => ({
      placeKey,
      text,
      choices,
      revision,
    })),
  ).toEqual([
    {
      placeKey: "agent:manager-f:thread-1",
      text: "Ship it Friday",
      choices: ["Friday"],
      revision: 2,
    },
  ]);

  clearSentAgentDraft("manager-f", "thread-1");
  expect([keptDraft("manager-f", "thread-1"), keptPicks("manager-f", "thread-1")]).toEqual([
    undefined,
    undefined,
  ]);

  applyRemotePicks("manager-f", "thread-1", { picks: { choices: ["Monday"], values: [] } });
  expect(localAgentDrafts().drafts.map((draft) => draft.choices)).toEqual([["Monday"]]);

  clearRemoteDraft("manager-f", "thread-1");
  expect(localAgentDrafts().drafts).toEqual([]);

  followDraftsAccount(false);
});

it("opens a thread's ask box on its kept picks only while the ask stands open at their revision", () => {
  followDraftsAccount(true);
  keepDraft("manager-h", "thread-1", { words: "Ship it", laidFor: undefined });
  keepPicks("manager-h", "thread-1", { picks: { choices: ["Friday"], values: [] }, revision: 1 });

  expect(standingPicks("manager-h", "thread-1", { status: INBOX_STATUS.OPEN, revision: 2 })).toBe(
    undefined,
  );
  expect(
    standingPicks("manager-h", "thread-1", { status: INBOX_STATUS.ANSWERED, revision: 1 }),
  ).toBe(undefined);
  expect(
    standingPicks("manager-h", "thread-1", { status: INBOX_STATUS.OPEN, revision: 1 })?.picks
      .choices,
  ).toEqual(["Friday"]);

  followDraftsAccount(false);
});

it("lets a thread's picks go once no ask in the thread stands open at their revision, naming only threads left empty", () => {
  followDraftsAccount(true);
  keepDraft("manager-g", "thread-1", { words: "Ship it", laidFor: undefined });
  keepPicks("manager-g", "thread-1", { picks: { choices: ["Friday"], values: [] }, revision: 2 });

  const asked = { agentId: "manager-g", chatThread: "thread-1", revision: 2 };

  expect(lapseThreadPicks([{ ...asked, status: INBOX_STATUS.OPEN }])).toEqual([]);
  expect(keptPicks("manager-g", "thread-1")?.revision).toBe(2);

  expect(lapseThreadPicks([{ ...asked, status: INBOX_STATUS.ANSWERED }])).toEqual([]);
  expect([keptDraft("manager-g", "thread-1")?.words, keptPicks("manager-g", "thread-1")]).toEqual([
    "Ship it",
    undefined,
  ]);

  keepDraft("manager-g", "thread-1", { words: " ", laidFor: undefined });
  keepPicks("manager-g", "thread-1", { picks: { choices: ["Friday"], values: [] }, revision: 2 });
  expect(lapseThreadPicks([{ ...asked, status: INBOX_STATUS.ANSWERED }])).toEqual([
    { agentId: "manager-g", thread: "thread-1" },
  ]);

  followDraftsAccount(false);
});

it("keeps the drafted agents unchanged while typing, so a drafts count isn't redrawn per keystroke", () => {
  followDraftsAccount(true);
  keepDraft("agent-e", undefined, { words: "S", laidFor: undefined });
  const drafting = localDraftAgents();

  keepDraft("agent-e", undefined, { words: "Sh", laidFor: undefined });
  keepDraft("agent-e", undefined, { words: "Ship", laidFor: undefined });
  expect(localDraftAgents()).toBe(drafting);

  keepDraft("manager-e", "thread-1", { words: "Follow up", laidFor: undefined });
  expect([...localDraftAgents()]).toEqual(["agent-e", "manager-e"]);

  discardAgentDraft("agent-e", undefined);
  discardAgentDraft("manager-e", "thread-1");
  expect(localDraftAgents().size).toBe(0);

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

function keptInMemory() {
  const kept = new Map<string, KeptDraftFiles>();
  let forgotten = 0;

  const keeper: DraftFilesKeeper = {
    keep: (entry) => {
      const key = composerDraftPlaceKey(entry.place);

      if (entry.files.length === 0) kept.delete(key);
      else kept.set(key, entry);
    },
    read: () => [...kept.values()],
    forget: () => {
      kept.clear();
      forgotten += 1;
    },
  };

  return { keeper, kept, forgotten: () => forgotten };
}

async function relaunched(keeper: DraftFilesKeeper) {
  vi.resetModules();
  const files = await import("../kept-draft-files.js");
  const drafts = await import("./composer-drafts.js");
  files.keepDraftFilesWith(keeper);
  drafts.followDraftsAccount(true);

  for (const { place, files: held, updatedAt } of files.readKeptDraftFiles()) {
    if (place.kind !== COMPOSER_DRAFT_PLACE.AGENT) continue;
    drafts.restoreKeptPictures(
      place.agentId,
      place.thread,
      held.map((file, at) => ({ id: `restored-${String(at)}`, file })),
      updatedAt,
    );
  }

  return drafts;
}

it("keeps a reply's pictures through a relaunch, and lets them go once it is sent", async () => {
  const device = keptInMemory();
  keepDraftFilesWith(device.keeper);
  followDraftsAccount(true);

  const file = { name: "Picture 1", mediaType: "image/png", data: "iVBORw0KGgo=" } as const;
  keepDraft("manager-e", "thread-e", { words: "Like this [Picture 1] ", laidFor: undefined });
  keepPictures("manager-e", "thread-e", [{ id: "picture-e", file }]);

  const after = await relaunched(device.keeper);
  expect(after.keptPictures("manager-e", "thread-e").map((picture) => picture.file)).toEqual([
    file,
  ]);
  expect(after.keptDraft("manager-e", "thread-e")?.words).toBe("[Picture 1] ");
  expect(after.localAgentDrafts().drafts.map((draft) => draft.attachmentCount)).toEqual([1]);

  after.clearSentAgentDraft("manager-e", "thread-e");
  expect(device.kept.size).toBe(0);
  after.followDraftsAccount(false);
});

it("forgets the pictures kept on the device when the account signs out", () => {
  const device = keptInMemory();
  keepDraftFilesWith(device.keeper);
  followDraftsAccount(true);

  keepPictures("agent-f", undefined, [
    { id: "picture-f", file: { name: "Picture 1", mediaType: "image/png", data: "iVBORw0KGgo=" } },
  ]);
  expect(device.kept.size).toBe(1);

  followDraftsAccount(false);
  expect(device.kept.size).toBe(0);
  expect(device.forgotten()).toBe(1);
});

it("keeps undelivered reply attachments through a relaunch and clears them on drop or sign-out", () => {
  const kept = new Map<string, KeptUndeliveredFiles>();
  let forgotten = 0;

  const keeper: UndeliveredFilesKeeper = {
    keep: (entry) => {
      if (entry.files.length === 0) kept.delete(entry.key);
      else kept.set(entry.key, entry);
    },
    read: () => [...kept.values()],
    forget: () => {
      kept.clear();
      forgotten += 1;
    },
  };

  keepUndeliveredFilesWith(keeper);
  const photo = { name: "tunnel.jpg", mediaType: "image/jpeg", data: "dHVubmVs" } as const;

  keepUndeliveredFiles("key-1", [photo], 1234);
  expect(readKeptUndeliveredFiles()).toEqual([{ key: "key-1", files: [photo], at: 1234 }]);

  keepUndeliveredFiles("key-1", [], 0);
  expect(readKeptUndeliveredFiles()).toEqual([]);

  keepUndeliveredFiles("key-2", [photo], 5678);
  forgetKeptUndeliveredFiles();
  expect(kept.size).toBe(0);
  expect(forgotten).toBe(1);

  stopKeepingUndeliveredFiles();
  keepUndeliveredFiles("key-3", [photo], 9999);
  expect(kept.size).toBe(0);
});
