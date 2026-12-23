import { COMPOSER_DRAFT_PLACE, composerDraftPlaceKey } from "@repo/features/composer-draft-wire";
import { INBOX_STATUS } from "@repo/features/inbox-wire";
import { expect, it, vi } from "vitest";
import {
  type DraftFilesKeeper,
  type DraftWordsKeeper,
  forgetKeptUndeliveredFiles,
  type KeptDraftFiles,
  type KeptDraftWords,
  type KeptUndeliveredFiles,
  keepDraftFilesWith,
  keepDraftWordsWith,
  keepUndeliveredFiles,
  keepUndeliveredFilesWith,
  readKeptUndeliveredFiles,
  stopKeepingUndeliveredFiles,
  type UndeliveredFilesKeeper,
} from "../kept-draft-files.js";
import type { HeldPicture } from "../use-attached-pictures.js";
import {
  clearSentAgentDraft,
  discardAgentDraft,
  followDraftsAccount,
  heardAgentDraft,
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

it("lists local agent and thread drafts until each is deleted or sent, emptying an open box on delete", () => {
  followDraftsAccount(true);
  keepDraft("agent-c", undefined, { words: "Check metrics", laidFor: undefined });
  keepDraft("manager-c", "thread-1", { words: "Follow up on deploy", laidFor: undefined });

  const listed = localAgentDrafts().map((d) => [d.placeKey, d.text]);
  expect(listed).toEqual([
    ["agent:agent-c", "Check metrics"],
    ["agent:manager-c:thread-1", "Follow up on deploy"],
  ]);

  const heard: Array<readonly [string, readonly HeldPicture[] | undefined]> = [];

  const stop = heardAgentDraft("agent-c", undefined, (words, pictures) =>
    heard.push([words, pictures]),
  );

  discardAgentDraft("agent-c", undefined);
  stop();
  expect(heard).toEqual([["", []]]);
  expect(localAgentDrafts().map((d) => d.placeKey)).toEqual(["agent:manager-c:thread-1"]);
  expect(keptDraft("agent-c", undefined)).toBeUndefined();

  clearSentAgentDraft("manager-c", "thread-1");
  expect(localAgentDrafts()).toEqual([]);

  followDraftsAccount(false);
});

it("holds a thread ask's picks beside the thread's words as one draft, gone with a send", () => {
  followDraftsAccount(true);
  keepDraft("manager-f", "thread-1", { words: "Ship it Friday", laidFor: undefined });
  keepPicks("manager-f", "thread-1", {
    picks: { choices: ["Friday"], values: [] },
    revision: 2,
  });

  expect(
    localAgentDrafts().map(({ placeKey, text, choices, revision }) => ({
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

  expect(localAgentDrafts()).toEqual([]);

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

it("lets a thread's picks go once no ask in the thread stands open at their revision, keeping its words", () => {
  followDraftsAccount(true);
  keepDraft("manager-g", "thread-1", { words: "Ship it", laidFor: undefined });
  keepPicks("manager-g", "thread-1", { picks: { choices: ["Friday"], values: [] }, revision: 2 });

  const asked = { agentId: "manager-g", chatThread: "thread-1", revision: 2 };

  lapseThreadPicks([{ ...asked, status: INBOX_STATUS.OPEN }]);
  expect(keptPicks("manager-g", "thread-1")?.revision).toBe(2);

  lapseThreadPicks([{ ...asked, status: INBOX_STATUS.ANSWERED }]);
  expect([keptDraft("manager-g", "thread-1")?.words, keptPicks("manager-g", "thread-1")]).toEqual([
    "Ship it",
    undefined,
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

function deviceInMemory() {
  const files = new Map<string, KeptDraftFiles>();
  const words = new Map<string, KeptDraftWords>();

  const filesKeeper: DraftFilesKeeper = {
    keep: (entry) => {
      const key = composerDraftPlaceKey(entry.place);

      if (entry.files.length === 0) files.delete(key);
      else files.set(key, entry);
    },
    read: () => [...files.values()],
    forget: () => files.clear(),
  };

  const wordsKeeper: DraftWordsKeeper = {
    keep: (entry) => words.set(composerDraftPlaceKey(entry.place), entry),
    drop: (place) => words.delete(composerDraftPlaceKey(place)),
    read: () => [...words.values()],
    forget: () => words.clear(),
  };

  return { files, words, filesKeeper, wordsKeeper };
}

type Device = ReturnType<typeof deviceInMemory>;

function keepOn(device: Device): void {
  keepDraftFilesWith(device.filesKeeper);
  keepDraftWordsWith(device.wordsKeeper);
  followDraftsAccount(true);
}

async function relaunched(device: Device) {
  vi.resetModules();
  const kept = await import("../kept-draft-files.js");
  const drafts = await import("./composer-drafts.js");
  kept.keepDraftFilesWith(device.filesKeeper);
  kept.keepDraftWordsWith(device.wordsKeeper);
  drafts.followDraftsAccount(true);

  for (const entry of kept.readKeptDraftWords()) {
    if (entry.place.kind === COMPOSER_DRAFT_PLACE.AGENT)
      drafts.restoreKeptDraft(entry.place, entry);
  }

  for (const { place, files, updatedAt } of kept.readKeptDraftFiles()) {
    if (place.kind !== COMPOSER_DRAFT_PLACE.AGENT) continue;
    drafts.restoreKeptPictures(
      place.agentId,
      place.thread,
      files.map((file, at) => ({ id: `restored-${String(at)}`, file })),
      updatedAt,
    );
  }

  return drafts;
}

it("restores a draft's words, picks, pictures, and time after a relaunch, keeps that time when its box opens, and restores nothing once it is sent", async () => {
  const device = deviceInMemory();
  let now = 1_000;
  const clock = vi.spyOn(Date, "now").mockImplementation(() => (now += 1));
  keepOn(device);

  const file = { name: "Picture 1", mediaType: "image/png", data: "iVBORw0KGgo=" } as const;
  keepDraft("agent-e", undefined, { words: "Ship", laidFor: undefined });
  keepDraft("agent-e", undefined, { words: "Ship it", laidFor: undefined });
  keepDraft("manager-e", "thread-e", { words: "Like this [Picture 1] ", laidFor: undefined });
  keepPictures("manager-e", "thread-e", [{ id: "picture-e", file }]);
  keepPicks("manager-e", "thread-e", { picks: { choices: ["Friday"], values: [] }, revision: 2 });
  const before = localAgentDrafts();

  const after = await relaunched(device);
  expect(after.localAgentDrafts()).toEqual(before);
  expect(after.keptDraft("agent-e", undefined)?.words).toBe("Ship it");
  expect(after.keptPictures("manager-e", "thread-e").map((picture) => picture.file)).toEqual([
    file,
  ]);
  expect(after.keptPicks("manager-e", "thread-e")).toMatchObject({
    picks: { choices: ["Friday"] },
    revision: 2,
  });

  after.keepPictures("manager-e", "thread-e", after.keptPictures("manager-e", "thread-e"));
  expect(after.localAgentDrafts()).toEqual(before);

  after.clearSentAgentDraft("agent-e", undefined);
  after.clearSentAgentDraft("manager-e", "thread-e");
  const last = await relaunched(device);
  expect(last.localAgentDrafts()).toEqual([]);
  clock.mockRestore();
  followDraftsAccount(false);
});

it("forgets the drafts kept on the device when the account signs out", () => {
  const device = deviceInMemory();
  keepOn(device);

  keepDraft("agent-f", undefined, { words: "Like this [Picture 1] ", laidFor: undefined });
  keepPictures("agent-f", undefined, [
    { id: "picture-f", file: { name: "Picture 1", mediaType: "image/png", data: "iVBORw0KGgo=" } },
  ]);
  expect([device.words.size, device.files.size]).toEqual([1, 1]);

  followDraftsAccount(false);
  expect([device.words.size, device.files.size]).toEqual([0, 0]);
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
