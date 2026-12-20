import { File, Paths } from "expo-file-system";
import { hostStateRootIn } from "./host/expo-file-system.js";
import { launchFixtureProfile } from "./host/launch-arguments.js";
import { LAUNCH_PHASE, launchPhaseMs, sinceLaunch } from "./launch-phases.js";
import { lastTapAt } from "./taps.js";

const RIG_FILE = `file://${hostStateRootIn(Paths.document.uri)}/rig/chat-load.json`;

const WINDOW_MS = 50_000;

const OPEN_SETTLE_MS = 3_000;

const MEASURED = launchFixtureProfile() === "inbox-manager-held";

type Cells = { count: number; max: number };

const cells: Cells = { count: 0, max: 0 };

if (MEASURED) {
  // SAFETY: a probe-only global the transcript's cells count themselves on.
  (globalThis as unknown as { rigCells?: Cells }).rigCells = cells;
}

const held = {
  heldAtOpen: 0,
  readAtOpen: 0,
  itemsAtOpen: 0,
  mountedAtOpen: 0,
  heldMax: 0,
  readMax: 0,
  itemsMax: 0,
  mountedMax: 0,
  tapToMountMs: -1,
  tapToDrawnMs: -1,
  mountToDrawnMs: -1,
  openLongTasks: 0,
  openLongestMs: 0,
  openLongTaskMs: 0,
  scrollLongTasks: 0,
  scrollLongestMs: 0,
  jsHeapAtOpen: -1,
  jsHeapAtEnd: -1,
};

type Open = {
  tapToMountMs: number;
  tapToDrawnMs: number;
  mountToDrawnMs: number;
  longTasks: number;
  longestMs: number;
};

const opens: Open[] = [];

let openNow: Open | undefined;

let openMountAt = 0;

let openTapAt: number | undefined;

let openWatch: PerformanceObserver | undefined;

const OPENS_FILE = `file://${hostStateRootIn(Paths.document.uri)}/rig/chat-opens.json`;

function writeOpens(): void {
  const file = new File(OPENS_FILE);
  file.parentDirectory.create({ intermediates: true, idempotent: true });
  file.writeSync(JSON.stringify({ opens }));
}

export function rigChatOpened(): void {
  if (!MEASURED) return;
  openWatch?.disconnect();
  openMountAt = performance.now();
  openTapAt = lastTapAt();
  const open: Open = {
    tapToMountMs: openTapAt === undefined ? -1 : openMountAt - openTapAt,
    tapToDrawnMs: -1,
    mountToDrawnMs: -1,
    longTasks: 0,
    longestMs: 0,
  };
  openNow = open;
  opens.push(open);
  openWatch = new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      open.longTasks += 1;
      open.longestMs = Math.max(open.longestMs, entry.duration);
    }
  });
  openWatch.observe({ type: "longtask" });
  const watch = openWatch;
  setTimeout(() => {
    watch.disconnect();
    writeOpens();
  }, OPEN_SETTLE_MS);
}

export function rigChatOpenDrawn(): void {
  const open = openNow;

  if (!MEASURED || open === undefined || open.mountToDrawnMs >= 0) return;
  const at = performance.now();
  open.mountToDrawnMs = at - openMountAt;
  open.tapToDrawnMs = openTapAt === undefined ? -1 : at - openTapAt;
}

let mountAt: number | undefined;
let drawnAt: number | undefined;
let tapAt: number | undefined;

function heap(): number {
  // SAFETY: Hermes's own instrumented stats, read only in the probe.
  const internal = (
    globalThis as unknown as {
      HermesInternal?: { getInstrumentedStats?: () => { js_heapSize?: number } };
    }
  ).HermesInternal;

  return internal?.getInstrumentedStats?.().js_heapSize ?? -1;
}

function settled(): boolean {
  return drawnAt !== undefined && performance.now() - drawnAt > OPEN_SETTLE_MS;
}

export function rigChatCounts(heldCount: number, read: number, items: number): void {
  if (!MEASURED || mountAt === undefined) return;
  held.heldMax = Math.max(held.heldMax, heldCount);
  held.readMax = Math.max(held.readMax, read);
  held.itemsMax = Math.max(held.itemsMax, items);

  if (!settled()) {
    held.heldAtOpen = heldCount;
    held.readAtOpen = read;
    held.itemsAtOpen = items;
  }
}

export function rigChatMounted(): void {
  if (!MEASURED || mountAt !== undefined) return;
  mountAt = performance.now();
  tapAt = lastTapAt();

  const watch = new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      if (settled()) {
        held.scrollLongTasks += 1;
        held.scrollLongestMs = Math.max(held.scrollLongestMs, entry.duration);
      } else {
        held.openLongTasks += 1;
        held.openLongTaskMs += entry.duration;
        held.openLongestMs = Math.max(held.openLongestMs, entry.duration);
      }
    }
  });

  watch.observe({ type: "longtask" });

  const tick = setInterval(() => {
    held.mountedMax = Math.max(held.mountedMax, cells.max);

    if (!settled()) held.mountedAtOpen = cells.count;
    else if (held.jsHeapAtOpen < 0) held.jsHeapAtOpen = heap();
  }, 100);

  setTimeout(() => {
    watch.disconnect();
    clearInterval(tick);
    held.jsHeapAtEnd = heap();
    held.mountedMax = Math.max(held.mountedMax, cells.max);
    const file = new File(RIG_FILE);
    file.parentDirectory.create({ intermediates: true, idempotent: true });
    file.writeSync(JSON.stringify({ windowMs: WINDOW_MS, ...held }));
  }, WINDOW_MS);
}

export function rigChatDrawn(): void {
  if (!MEASURED || mountAt === undefined || drawnAt !== undefined) return;
  drawnAt = performance.now();
  held.mountToDrawnMs = drawnAt - mountAt;
  held.tapToMountMs = tapAt === undefined ? -1 : mountAt - tapAt;
  held.tapToDrawnMs = tapAt === undefined ? -1 : drawnAt - tapAt;
}

const LAUNCH_FILE = `file://${hostStateRootIn(Paths.document.uri)}/rig/launch.json`;

const LAUNCH_WRITTEN_MS = 25_000;

const launchSeen = {
  firstFrameMs: -1,
  rowsDrawnMs: -1,
  warmStartMs: -1,
  warmDoneMs: -1,
  warmLongTasks: 0,
  warmLongestMs: 0,
  earlyLongTasks: 0,
  earlyLongestMs: 0,
  earlyLongTaskMs: 0,
};

let warmWatch: PerformanceObserver | undefined;

export function rigWarmStarted(): void {
  if (!MEASURED) return;
  launchSeen.warmStartMs = sinceLaunch() ?? -1;
  warmWatch = new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      launchSeen.warmLongTasks += 1;
      launchSeen.warmLongestMs = Math.max(launchSeen.warmLongestMs, entry.duration);
    }
  });
  warmWatch.observe({ type: "longtask" });
}

export function rigWarmDone(): void {
  if (!MEASURED) return;
  launchSeen.warmDoneMs = sinceLaunch() ?? -1;
  setTimeout(() => warmWatch?.disconnect(), 500);
}

if (MEASURED) {
  const early = new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      launchSeen.earlyLongTasks += 1;
      launchSeen.earlyLongTaskMs += entry.duration;
      launchSeen.earlyLongestMs = Math.max(launchSeen.earlyLongestMs, entry.duration);
    }
  });
  early.observe({ type: "longtask" });

  setTimeout(() => {
    early.disconnect();
    launchSeen.firstFrameMs = launchPhaseMs(LAUNCH_PHASE.FIRST_FRAME) ?? -1;
    launchSeen.rowsDrawnMs = launchPhaseMs(LAUNCH_PHASE.ROWS_DRAWN) ?? -1;
    const file = new File(LAUNCH_FILE);
    file.parentDirectory.create({ intermediates: true, idempotent: true });
    file.writeSync(JSON.stringify(launchSeen));
  }, LAUNCH_WRITTEN_MS);
}
