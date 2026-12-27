import { COMPOSER_DRAFT_PLACE } from "@repo/features/composer-draft-wire";
import { INBOX_STATUS } from "@repo/features/inbox-wire";
import { AppState } from "react-native";
import { expect, it, onTestFinished, vi } from "vitest";
import { type DraftStores, type KeptStore, keepDraftsIn } from "../kept-draft-files.js";
import type { HeldPicture } from "../use-attached-pictures.js";
import {
  clearSentAgentDraft,
  discardAgentDraft,
  followDraftsAccount,
  heardAgentDraft,
  heardDrafts,
  keepDraft,
  keepPicks,
  keepPictures,
  keepTypedDraft,
  keptDraft,
  keptPicks,
  keptPictures,
  lapseThreadPicks,
  localAgentDrafts,
  localDraftAgents,
  restoreKeptDraft,
  standingPicks,
} from "./composer-drafts.js";

it("opens the next account's composers empty after the last account signs out", () => {
  const draft = { words: "Ship it once CI is green" };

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
  keepDraft("agent-c", undefined, { words: "Check metrics" });
  keepDraft("manager-c", "thread-1", { words: "Follow up on deploy" });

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
  keepDraft("manager-f", "thread-1", { words: "Ship it Friday" });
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
  keepDraft("manager-h", "thread-1", { words: "Ship it" });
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
  keepDraft("manager-g", "thread-1", { words: "Ship it" });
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
  keepDraft("agent-e", undefined, { words: "S" });
  const drafting = localDraftAgents();

  keepDraft("agent-e", undefined, { words: "Sh" });
  keepDraft("agent-e", undefined, { words: "Ship" });
  expect(localDraftAgents()).toBe(drafting);

  keepDraft("manager-e", "thread-1", { words: "Follow up" });
  expect([...localDraftAgents()]).toEqual(["agent-e", "manager-e"]);

  discardAgentDraft("agent-e", undefined);
  discardAgentDraft("manager-e", "thread-1");
  expect(localDraftAgents().size).toBe(0);

  followDraftsAccount(false);
});

function storeInMemory<Kept>(): KeptStore<Kept> {
  const held = new Map<string, Kept>();

  return {
    write: (key, kept) => {
      if (kept === undefined) held.delete(key);
      else held.set(key, kept);
    },
    read: () => [...held.values()],
    forget: () => held.clear(),
  };
}

function deviceInMemory(): DraftStores {
  return { words: storeInMemory(), files: storeInMemory(), undelivered: storeInMemory() };
}

function keepOn(device: DraftStores): void {
  keepDraftsIn(device);
  followDraftsAccount(true);
}

async function relaunched(device: DraftStores) {
  vi.resetModules();
  const kept = await import("../kept-draft-files.js");
  const drafts = await import("./composer-drafts.js");
  kept.keepDraftsIn(device);
  drafts.followDraftsAccount(true);

  for (const entry of device.words.read()) {
    if (entry.place.kind === COMPOSER_DRAFT_PLACE.AGENT)
      drafts.restoreKeptDraft(entry.place, entry);
  }

  for (const { place, files, updatedAt } of device.files.read()) {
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
  keepDraft("agent-e", undefined, { words: "Ship" });
  keepDraft("agent-e", undefined, { words: "Ship it" });
  keepDraft("manager-e", "thread-e", { words: "Like this [Picture 1] " });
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

  keepDraft("agent-f", undefined, { words: "Like this [Picture 1] " });
  keepPictures("agent-f", undefined, [
    { id: "picture-f", file: { name: "Picture 1", mediaType: "image/png", data: "iVBORw0KGgo=" } },
  ]);
  expect([device.words.read().length, device.files.read().length]).toEqual([1, 1]);

  followDraftsAccount(false);
  expect([device.words.read().length, device.files.read().length]).toEqual([0, 0]);
});

function typing() {
  vi.useFakeTimers();
  const device = deviceInMemory();
  keepOn(device);
  let left: (() => void) | undefined;

  const appState = vi.spyOn(AppState, "addEventListener").mockImplementation((_, listener) => {
    left = () => listener("background");

    return {
      remove: () => {
        left = undefined;
      },
    };
  });

  const heard = vi.fn();
  const stop = heardDrafts(heard);

  onTestFinished(() => {
    stop();
    followDraftsAccount(false);
    appState.mockRestore();
    vi.useRealTimers();
  });

  return {
    heard,
    onDevice: () => device.words.read().map((kept) => kept.text),
    leaveApp: () => left?.(),
  };
}

it.each([
  ["agent-t", undefined],
  ["manager-t", "thread-t"],
])(
  "tells no list and writes no file per key typed to %s, then once typing rests",
  (agentId, thread) => {
    const { heard, onDevice } = typing();

    for (const words of ["S", "Sh", "Shi", "Ship"]) {
      keepTypedDraft(agentId, thread, { words });
      vi.advanceTimersByTime(200);
      expect(keptDraft(agentId, thread)?.words).toBe(words);
    }

    expect(heard).not.toHaveBeenCalled();
    expect([localAgentDrafts(), onDevice()]).toEqual([[], []]);

    vi.runAllTimers();
    expect(heard).toHaveBeenCalledOnce();
    expect(localAgentDrafts().map((draft) => draft.text)).toEqual(["Ship"]);
    expect(onDevice()).toEqual(["Ship"]);
  },
);

it("keeps typed words on the device as the app leaves the screen", () => {
  const { onDevice, leaveApp } = typing();

  keepTypedDraft("manager-t", "thread-t", { words: "Ship" });
  leaveApp();
  expect(onDevice()).toEqual(["Ship"]);
});

it("lists nothing after a send that came before typing rested", () => {
  const { heard, onDevice } = typing();

  keepTypedDraft("manager-t", "thread-t", { words: "Ship" });
  clearSentAgentDraft("manager-t", "thread-t");
  vi.runAllTimers();
  expect(heard).toHaveBeenCalledOnce();
  expect([localAgentDrafts(), onDevice()]).toEqual([[], []]);
});

it("restores no older words over the ones just typed", () => {
  typing();

  keepTypedDraft("manager-t", "thread-t", { words: "Typed since" });
  restoreKeptDraft(
    { kind: COMPOSER_DRAFT_PLACE.AGENT, taskId: null, agentId: "manager-t", thread: "thread-t" },
    {
      place: {
        kind: COMPOSER_DRAFT_PLACE.AGENT,
        taskId: null,
        agentId: "manager-t",
        thread: "thread-t",
      },
      text: "Kept before",
      choices: [],
      values: [],
      updatedAt: 1,
    },
  );
  expect(keptDraft("manager-t", "thread-t")?.words).toBe("Typed since");
});
