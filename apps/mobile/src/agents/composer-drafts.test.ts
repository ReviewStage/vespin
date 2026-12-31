import { COMPOSER_DRAFT_PLACE } from "@repo/features/composer-draft-wire";
import type { DraftPicks } from "@repo/features/inbox-draft";
import { INBOX_STATUS } from "@repo/features/inbox-wire";
import { AppState } from "react-native";
import { expect, it, onTestFinished, vi } from "vitest";
import type {
  DraftStores,
  KeptDraftFiles,
  KeptDraftWords,
  KeptStore,
  KeptUndeliveredFiles,
} from "../kept-draft-files.js";
import type { HeldPicture } from "../use-attached-pictures.js";
import {
  agentDraftPlace,
  clearSentAgentDraft,
  discardDraft,
  editDraft,
  followDraftsAccount,
  forgetDraftsAccount,
  heardAgentDraft,
  heardDrafts,
  keepPictures,
  keepTypedDraft,
  keptDraft,
  keptPicks,
  keptPictures,
  lapseThreadPicks,
  localAgentDrafts,
  localDraftAgents,
  type PictureOf,
  restoreDrafts,
} from "./composer-drafts.js";

const pictureOf: PictureOf = (file) => ({ id: file.name, file });

interface MemoryStore<Kept> extends KeptStore<Kept> {
  readonly kept: () => readonly Kept[];
}

function storeInMemory<Kept>(): MemoryStore<Kept> {
  const held = new Map<string, Kept>();

  return {
    write: (key, kept) => {
      if (kept === undefined) held.delete(key);
      else held.set(key, kept);
    },
    kept: () => [...held.values()],
    read: async () => [...held.values()],
    forget: () => held.clear(),
  };
}

function deviceInMemory() {
  return {
    words: storeInMemory<KeptDraftWords>(),
    files: storeInMemory<KeptDraftFiles>(),
    undelivered: storeInMemory<KeptUndeliveredFiles>(),
  };
}

function signIn(device = deviceInMemory(), accountId = "account-a") {
  followDraftsAccount(accountId, device);

  return device;
}

const idle = () => Promise.resolve();

function keepDraft(agentId: string, thread: string | undefined, { words }: { words: string }) {
  editDraft(agentDraftPlace(agentId, thread), (was) => ({ ...was, text: words }));
}

function keepPicks(
  agentId: string,
  thread: string,
  { picks, revision }: { picks: DraftPicks; revision: number },
) {
  editDraft(agentDraftPlace(agentId, thread), (was) => ({ ...was, ...picks, revision }));
}

it("opens the next account's composers empty after the last account signs out", () => {
  const draft = { words: "Ship it once CI is green" };

  signIn();
  keepDraft("agent-a", undefined, draft);
  keepDraft("manager-a", "thread-a", draft);

  const picture: HeldPicture = {
    id: "picture-a",
    file: { name: "Picture 1", mediaType: "image/png", data: "iVBORw0KGgo=" },
  };

  keepPictures("agent-a", undefined, [picture]);
  keepPictures("manager-a", "thread-a", [picture]);

  forgetDraftsAccount();
  signIn();

  expect([keptDraft("agent-a", undefined), keptDraft("manager-a", "thread-a")]).toEqual([
    undefined,
    undefined,
  ]);
  expect([
    keptPictures("agent-a", undefined, pictureOf),
    keptPictures("manager-a", "thread-a", pictureOf),
  ]).toEqual([[], []]);
});

it("lists local agent and thread drafts until each is deleted or sent, emptying an open box on delete", () => {
  signIn();
  keepDraft("agent-c", undefined, { words: "Check metrics" });
  keepDraft("manager-c", "thread-1", { words: "Follow up on deploy" });

  const listed = localAgentDrafts().map((d) => [d.placeKey, d.text]);
  expect(listed).toEqual([
    ["agent:agent-c", "Check metrics"],
    ["agent:manager-c:thread-1", "Follow up on deploy"],
  ]);

  const heard: string[] = [];

  const stop = heardAgentDraft("agent-c", undefined, (words) => {
    heard.push(words);
  });

  discardDraft(agentDraftPlace("agent-c", undefined));
  stop();
  expect(heard).toEqual([""]);
  expect(localAgentDrafts().map((d) => d.placeKey)).toEqual(["agent:manager-c:thread-1"]);
  expect(keptDraft("agent-c", undefined)).toBeUndefined();

  clearSentAgentDraft("manager-c", "thread-1");
  expect(localAgentDrafts()).toEqual([]);

  forgetDraftsAccount();
});

it("holds a thread ask's picks beside the thread's words as one draft, gone with a send", () => {
  signIn();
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

  forgetDraftsAccount();
});

it("lets a thread's picks go once no ask in the thread stands open at their revision, keeping its words", () => {
  signIn();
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

  forgetDraftsAccount();
});

it("keeps the drafted agents unchanged while typing, so a drafts count isn't redrawn per keystroke", () => {
  signIn();
  keepDraft("agent-e", undefined, { words: "S" });
  const drafting = localDraftAgents();

  keepDraft("agent-e", undefined, { words: "Sh" });
  keepDraft("agent-e", undefined, { words: "Ship" });
  expect(localDraftAgents()).toBe(drafting);

  keepDraft("manager-e", "thread-1", { words: "Follow up" });
  expect([...localDraftAgents()]).toEqual(["agent-e", "manager-e"]);

  discardDraft(agentDraftPlace("agent-e", undefined));
  discardDraft(agentDraftPlace("manager-e", "thread-1"));
  expect(localDraftAgents().size).toBe(0);

  forgetDraftsAccount();
});

async function relaunched(device: DraftStores) {
  vi.resetModules();
  const drafts = await import("./composer-drafts.js");
  drafts.followDraftsAccount("account-a", device);
  await drafts.restoreDrafts(device, idle);

  return drafts;
}

it("restores a draft's words, picks, pictures, and time after a relaunch, keeps that time when its box opens, and restores nothing once it is sent", async () => {
  const device = deviceInMemory();
  let now = 1_000;
  const clock = vi.spyOn(Date, "now").mockImplementation(() => (now += 1));
  signIn(device);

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
  expect(
    after.keptPictures("manager-e", "thread-e", pictureOf).map((picture) => picture.file),
  ).toEqual([file]);
  expect(after.keptPicks("manager-e", "thread-e")).toMatchObject({
    picks: { choices: ["Friday"] },
    revision: 2,
  });

  after.keepPictures(
    "manager-e",
    "thread-e",
    after.keptPictures("manager-e", "thread-e", pictureOf),
  );
  expect(after.localAgentDrafts()).toEqual(before);

  after.clearSentAgentDraft("agent-e", undefined);
  after.clearSentAgentDraft("manager-e", "thread-e");
  const last = await relaunched(device);
  expect(last.localAgentDrafts()).toEqual([]);
  clock.mockRestore();
  forgetDraftsAccount();
});

it("forgets the drafts kept on the device when the account signs out", () => {
  const device = deviceInMemory();
  signIn(device);

  keepDraft("agent-f", undefined, { words: "Like this [Picture 1] " });
  keepPictures("agent-f", undefined, [
    { id: "picture-f", file: { name: "Picture 1", mediaType: "image/png", data: "iVBORw0KGgo=" } },
  ]);
  expect([device.words.kept().length, device.files.kept().length]).toEqual([1, 1]);

  forgetDraftsAccount();
  expect([device.words.kept().length, device.files.kept().length]).toEqual([0, 0]);
});

function typing() {
  vi.useFakeTimers();
  const device = deviceInMemory();
  signIn(device);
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
    forgetDraftsAccount();
    appState.mockRestore();
    vi.useRealTimers();
  });

  return {
    heard,
    onDevice: () => device.words.kept().map((kept) => kept.text),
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

it("tells an open box what changed its draft elsewhere, never its own typing", () => {
  signIn();
  const heard = vi.fn();
  const stop = heardAgentDraft("manager-b", "thread-b", heard);

  keepTypedDraft("manager-b", "thread-b", { words: "Ship" });
  expect(heard).not.toHaveBeenCalled();

  keepDraft("manager-b", "thread-b", { words: "Ship it Friday" });
  expect(heard).toHaveBeenCalledExactlyOnceWith("Ship it Friday");
  stop();
  forgetDraftsAccount();
});

it("shows and keeps none of an account's drafts to the account signed in after it", () => {
  const first = signIn();
  keepTypedDraft("agent-s", undefined, { words: "Only mine" });

  const second = signIn(deviceInMemory(), "account-b");
  expect([keptDraft("agent-s", undefined), localAgentDrafts()]).toEqual([undefined, []]);
  keepDraft("agent-s", undefined, { words: "Theirs" });
  expect(first.words.kept().map((kept) => kept.text)).not.toContain("Theirs");
  expect(second.words.kept().map((kept) => kept.text)).toEqual(["Theirs"]);
  forgetDraftsAccount();
  expect(second.words.kept()).toEqual([]);
});

it("marks a picture kept without its words, leaving the draft's time as it was", async () => {
  const device = deviceInMemory();

  const place = {
    kind: COMPOSER_DRAFT_PLACE.AGENT,
    taskId: null,
    agentId: "agent-m",
  } as const;

  device.files.write("agent:agent-m", {
    place,
    files: [{ name: "Picture 1", mediaType: "image/png", data: "iVBORw0KGgo=" }],
    updatedAt: 5,
  });
  signIn(device);
  await restoreDrafts(device, idle);

  expect(localAgentDrafts()).toMatchObject([
    { text: "[Picture 1] ", attachmentCount: 1, updatedAt: 5 },
  ]);
  expect(keptPictures("agent-m", undefined, pictureOf)).toHaveLength(1);
  forgetDraftsAccount();
  expect(device.files.kept()).toEqual([]);
});

it("lets the oldest draft go, pictures too, once the device holds more than it keeps", async () => {
  const device = deviceInMemory();
  const file = { name: "Picture 1", mediaType: "image/png", data: "iVBORw0KGgo=" } as const;

  for (let at = 200; at >= 1; at -= 1) {
    const place = agentDraftPlace(`agent-${String(at)}`, undefined);
    const key = `agent:agent-${String(at)}`;
    device.words.write(key, { place, text: "Kept", choices: [], values: [], updatedAt: at });

    if (at === 1 || at === 200) device.files.write(key, { place, files: [file], updatedAt: at });
  }

  signIn(device);
  await restoreDrafts(device, idle);
  keepDraft("agent-new", undefined, { words: "Newest" });
  await Promise.resolve();

  const after = await relaunched(device);
  expect(after.localAgentDrafts()).toHaveLength(200);
  expect(after.keptDraft("agent-1", undefined)).toBeUndefined();
  expect(after.keptPictures("agent-200", undefined, pictureOf)).toHaveLength(1);
  expect(device.files.kept().map((kept) => kept.place.agentId)).toEqual(["agent-200"]);
  forgetDraftsAccount();
});

it("restores kept drafts under what was typed before they were read, telling an open box", async () => {
  const device = deviceInMemory();
  const file = { name: "Picture 1", mediaType: "image/png", data: "iVBORw0KGgo=" } as const;

  for (const agentId of ["agent-open", "agent-typed"]) {
    const place = agentDraftPlace(agentId, undefined);
    const key = `agent:${agentId}`;
    device.words.write(key, { place, text: "Kept", choices: [], values: [], updatedAt: 5 });
    device.files.write(key, { place, files: [file], updatedAt: 5 });
  }

  const read = vi.spyOn(device.words, "read");
  signIn(device);
  expect(read).not.toHaveBeenCalled();
  expect(localAgentDrafts()).toEqual([]);
  const open = vi.fn();
  const typed = vi.fn();
  const stopOpen = heardAgentDraft("agent-open", undefined, open);
  const stopTyped = heardAgentDraft("agent-typed", undefined, typed);
  keepTypedDraft("agent-typed", undefined, { words: "Typed" });
  await restoreDrafts(device, idle);

  expect(open).toHaveBeenLastCalledWith("Kept [Picture 1] ");
  expect(typed).toHaveBeenLastCalledWith("Typed [Picture 1] ");
  expect(keptPictures("agent-typed", undefined, pictureOf)).toHaveLength(1);
  expect(device.words.kept().map((kept) => kept.text)).toEqual(["Kept", "Typed"]);
  stopOpen();
  stopTyped();
  forgetDraftsAccount();
});

it.each(["before they are read", "while its files are read"])(
  "restores nothing for an account that signs out %s",
  async (signsOut) => {
    const device = deviceInMemory();
    const place = agentDraftPlace("agent-o", undefined);
    device.words.write("agent:agent-o", {
      place,
      text: "Only mine",
      choices: [],
      values: [],
      updatedAt: 5,
    });
    signIn(device);

    const idles: (() => void)[] = [];
    const read = vi.spyOn(device.words, "read");

    const nextIdle = () =>
      new Promise<void>((resolve) => {
        idles.push(resolve);
      });

    const restoring = restoreDrafts(device, nextIdle);

    if (signsOut === "while its files are read") {
      idles.shift()?.();
      await vi.waitFor(() => expect(idles).toHaveLength(1));
    }

    forgetDraftsAccount();
    signIn(deviceInMemory(), "account-b");
    idles.shift()?.();
    await restoring;

    expect(read).toHaveBeenCalledTimes(signsOut === "before they are read" ? 0 : 1);

    expect(localAgentDrafts()).toEqual([]);
    expect(device.words.kept()).toEqual([]);
    forgetDraftsAccount();
  },
);
