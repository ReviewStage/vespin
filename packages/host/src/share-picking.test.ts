import { SHARE_PICK_SOURCE_KIND, type SharePickerOffer } from "@repo/features/voice-wire";
import { expect, test } from "vitest";
import { type ListedSource, sharePicking, systemPickerAnswers } from "./share-picking.js";

const PANEL = "panel";

const OTHER_PANEL = "other-panel";

const SAFARI: ListedSource<string> = {
  source: "captured-safari",
  shown: { id: "window:41:0", kind: SHARE_PICK_SOURCE_KIND.WINDOW, name: "Safari" },
};

const DISPLAY: ListedSource<string> = {
  source: "captured-display",
  shown: { id: "screen:1:0", kind: SHARE_PICK_SOURCE_KIND.DISPLAY, name: "Entire Screen" },
};

function settled(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function picking(standing: {
  systemPicker?: boolean;
  recording?: boolean;
  agent?: string;
  list?: () => Promise<readonly ListedSource<string>[]>;
}) {
  const offers: { page: string; offer: SharePickerOffer }[] = [];
  const answers: boolean[] = [];
  let minted = 0;

  const door = sharePicking<string, string>({
    systemPicker: standing.systemPicker === true,
    screenRecording: () => Promise.resolve(standing.recording !== false),
    list: standing.list ?? (() => Promise.resolve([SAFARI, DISPLAY])),
    agentName: () => standing.agent,
    offer: (page, offer) => {
      offers.push({ page, offer });

      return true;
    },
    mintId: () => `pick-${++minted}`,
  });

  const ask = async (page = PANEL) => {
    await door.ask(page, (granted) => answers.push(granted));
    await settled();
  };

  return { door, offers, answers, ask };
}

test("macOS 15 and later leave the pick to Apple's picker", () => {
  expect(systemPickerAnswers("darwin", "15.1.0")).toBe(true);
  expect(systemPickerAnswers("darwin", "26.0")).toBe(true);
  expect(systemPickerAnswers("darwin", "14.7.2")).toBe(false);
  expect(systemPickerAnswers("linux", "6.8.0")).toBe(false);
});

test("Apple's picker answers at once, with no sheet of Vespin's", async () => {
  const { door, offers, answers, ask } = picking({ systemPicker: true, agent: "Product" });
  await ask();
  expect(answers).toEqual([true]);
  expect(offers).toEqual([]);
  expect(door.take(PANEL)).toBeUndefined();
});

test("the sheet offers the listed sources and shares the one the member picks", async () => {
  const { door, offers, answers, ask } = picking({ agent: "Product" });
  await ask();
  expect(offers).toEqual([
    {
      page: PANEL,
      offer: { pickId: "pick-1", agentName: "Product", sources: [SAFARI.shown, DISPLAY.shown] },
    },
  ]);
  expect(answers).toEqual([]);

  expect(door.pick(PANEL, { pickId: "pick-1", sourceId: SAFARI.shown.id })).toBe(true);
  expect(answers).toEqual([true]);
  expect(door.take(PANEL)).toBe(SAFARI.source);
  expect(door.take(PANEL)).toBeUndefined();
});

test("a cancel, or a source the sheet never offered, is refused", async () => {
  const { door, answers, ask } = picking({ agent: "Product" });
  await ask();
  expect(door.pick(PANEL, { pickId: "pick-1", sourceId: null })).toBe(true);
  await ask();
  expect(door.pick(PANEL, { pickId: "pick-2", sourceId: "window:99:0" })).toBe(true);
  expect(answers).toEqual([false, false]);
  expect(door.take(PANEL)).toBeUndefined();
});

test("a pick for another sheet or another page leaves the open sheet waiting", async () => {
  const { door, answers, ask } = picking({ agent: "Product" });
  await ask();
  expect(door.pick(PANEL, { pickId: "pick-9", sourceId: SAFARI.shown.id })).toBe(false);
  expect(door.pick(OTHER_PANEL, { pickId: "pick-1", sourceId: SAFARI.shown.id })).toBe(false);
  expect(answers).toEqual([]);
  expect(door.pick(PANEL, { pickId: "pick-1", sourceId: DISPLAY.shown.id })).toBe(true);
  expect(door.take(PANEL)).toBe(DISPLAY.source);
});

test("Screen Recording off grants the ask with nothing to share, so the capture fails as blocked", async () => {
  const { door, offers, answers, ask } = picking({ recording: false, agent: "Product" });
  await ask();
  expect(offers).toEqual([]);
  expect(answers).toEqual([true]);
  expect(door.take(PANEL)).toBeUndefined();
});

test("a call that ends refuses the open sheet and one still being listed", async () => {
  const open = picking({ agent: "Product" });
  await open.ask();
  open.door.end();
  expect(open.answers).toEqual([false]);
  expect(open.door.pick(PANEL, { pickId: "pick-1", sourceId: SAFARI.shown.id })).toBe(false);

  const listing = picking({ agent: "Product" });
  listing.door.ask(PANEL, (granted) => listing.answers.push(granted));
  listing.door.end();
  await settled();
  expect(listing.answers).toEqual([false]);
  expect(listing.offers).toEqual([]);

  const gone = picking({});
  await gone.ask();
  expect(gone.answers).toEqual([false]);
});

test("a listing that fails refuses the share, so the next Share can ask again", async () => {
  const listing = new Error("getSources failed");
  const { door, answers } = picking({ agent: "Product", list: () => Promise.reject(listing) });
  await expect(door.ask(PANEL, (granted) => answers.push(granted))).rejects.toBe(listing);
  expect(answers).toEqual([false]);
});
