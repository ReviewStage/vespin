import { describe, expect, it } from "vitest";
import {
  MainCollections,
  MainSleeps,
  nativeMainStack,
  STALL_HELD_BY,
  stallHeldBy,
  stallSendsEvent,
} from "./main-stall.js";

const TICKED_BEFORE_SLEEP = 1_000;
const SUSPENDED_AT = 900;
const RESUMED_AT = 900_000;

describe("MainSleeps", () => {
  it.each([
    {
      name: "a stall the Mac slept through, its report handled before main hears it woke",
      stall: { startedAt: TICKED_BEFORE_SLEEP, endedAt: RESUMED_AT + 50 },
      events: ["suspend"],
      slept: true,
    },
    {
      name: "a stall the Mac slept through, its report handled after main hears it woke",
      stall: { startedAt: TICKED_BEFORE_SLEEP, endedAt: RESUMED_AT + 50 },
      events: ["suspend", "resume"],
      slept: true,
    },
    {
      name: "a stall that began after the Mac woke",
      stall: { startedAt: RESUMED_AT + 5_000, endedAt: RESUMED_AT + 7_000 },
      events: ["suspend", "resume"],
      slept: false,
    },
    {
      name: "a stall that ended before the Mac went to sleep, its report handled after it woke",
      stall: { startedAt: SUSPENDED_AT - 3_000, endedAt: SUSPENDED_AT - 1_000 },
      events: ["suspend", "resume"],
      slept: false,
    },
    {
      name: "a stall on a Mac that never slept",
      stall: { startedAt: TICKED_BEFORE_SLEEP, endedAt: TICKED_BEFORE_SLEEP + 2_000 },
      events: [],
      slept: false,
    },
  ])("says whether the Mac slept within $name", ({ stall, events, slept }) => {
    const sleeps = new MainSleeps();

    if (events.includes("suspend")) sleeps.suspended(SUSPENDED_AT);

    if (events.includes("resume")) sleeps.resumed(RESUMED_AT);

    expect(sleeps.sleptWithin(stall)).toBe(slept);
  });
});

describe("stallHeldBy", () => {
  const stall = { startedAt: 10_000, endedAt: 10_400, durationMs: 300 };

  it.each([
    {
      name: "a major collection that began before the stall and held most of it",
      collections: [{ startedAt: 9_900, durationMs: 450, major: true }],
      pauseWaitMs: 240,
      heldBy: STALL_HELD_BY.GC,
    },
    {
      name: "a pause that landed at once, the collections around it outside the stall",
      collections: [
        { startedAt: 9_000, durationMs: 900, major: true },
        { startedAt: 10_400, durationMs: 200, major: true },
      ],
      pauseWaitMs: 3,
      heldBy: STALL_HELD_BY.SCRIPT,
    },
    {
      name: "a collection in the tick before the stall was measured from",
      collections: [{ startedAt: 10_000, durationMs: 160, major: true }],
      pauseWaitMs: 3,
      heldBy: STALL_HELD_BY.SCRIPT,
    },
    {
      name: "a pause that waited for the loop to come back into script",
      collections: [{ startedAt: 10_100, durationMs: 20, major: false }],
      pauseWaitMs: 180,
      heldBy: STALL_HELD_BY.NATIVE,
    },
    {
      name: "a pause that never landed within the stall",
      collections: [],
      pauseWaitMs: undefined,
      heldBy: STALL_HELD_BY.UNKNOWN,
    },
  ])("names $name", ({ collections, pauseWaitMs, heldBy }) => {
    const kept = new MainCollections();

    for (const collection of collections) kept.collected(collection);

    expect(stallHeldBy({ ...stall, pauseWaitMs }, kept.within(stall))).toBe(heldBy);
  });
});

describe("stallSendsEvent", () => {
  const native = {
    frames: [],
    images: [],
    samples: 804,
    busySamples: 9,
    callGraph: "",
  };

  it.each([
    {
      name: "a native stall with no sampled stack",
      stall: { native: undefined },
      heldBy: STALL_HELD_BY.NATIVE,
      sends: false,
    },
    {
      name: "a native stall with its stack sampled",
      stall: { native },
      heldBy: STALL_HELD_BY.NATIVE,
      sends: true,
    },
    {
      name: "a script stall",
      stall: { native: undefined },
      heldBy: STALL_HELD_BY.SCRIPT,
      sends: true,
    },
  ])("says whether $name is sent to Sentry", ({ stall, heldBy, sends }) => {
    expect(stallSendsEvent(stall, heldBy)).toBe(sends);
  });
});

const SAMPLED_REPORT = [
  "Sampling process 4242 for 1 second with 1 millisecond of run time between samples",
  "",
  "Call graph:",
  "    1000 Thread_1   DispatchQueue_1: com.apple.main-thread  (serial)",
  "    + 1000 start  (in dyld) + 6688  [0x1920ebe80]",
  "    +   1000 -[NSApplication run]  (in AppKit) + 396  [0x196b2b90c]",
  "    +     1000 __CFRunLoopRun  (in CoreFoundation) + 1172  [0x192581334]",
  "    +       700 __CFRunLoopServiceMachPort  (in CoreFoundation) + 160  [0x192582aec]",
  "    +       ! 700 mach_msg2_trap  (in libsystem_kernel.dylib) + 8  [0x19247cc20]",
  "    +       300 __CFRunLoopDoSources0  (in CoreFoundation) + 244  [0x192580d10]",
  "    +         280 uv_run  (in Electron Framework) + 120  [0x112c7a484]",
  "    +         : 280 sqlite3_step  (in Electron Framework) + 64  [0x113000040]",
  "    +         : | 280 pread  (in libsystem_kernel.dylib) + 8  [0x19247d000]",
  "    +         20 -[NSWindow sendEvent:]  (in AppKit) + 12  [0x196b30000]",
  "    1000 Thread_2: com.github.electron.worker",
  "    + 1000 thread_start  (in libsystem_pthread.dylib) + 8  [0x1924bccec]",
  "    +   1000 heavy_worker_loop  (in Electron Framework) + 4  [0x112000004]",
  "",
  "Total number in stack (recursive counted multiple, when >=5):",
  "",
  "Binary Images:",
  "       0x110eb8000 -        0x11c91a333 +com.github.Electron.framework (43.8.9) <4C4C4435-5555-3144-A1AB-1079E5CF281E> /Users/someone/Applications/Vespin.app/Contents/Frameworks/Electron Framework.framework/Versions/A/Electron Framework",
  "       0x19247c000 -        0x1924ba9ab  libsystem_kernel.dylib (13432.1.9) <F63BF418-8F75-34A4-AAF1-8CAF2B9B6A05> /usr/lib/system/libsystem_kernel.dylib",
  "       0x192501000 -        0x192991e9f  com.apple.CoreFoundation (6.9 - 5027.0.69) <727E905E-F344-3823-8E13-E7A096388321> /System/Library/Frameworks/CoreFoundation.framework/Versions/A/CoreFoundation",
  "       0x196aff000 -        0x19814150b  com.apple.AppKit (6.9 - 2775.10.103.1) <2688AFBC-5C39-3132-BCF5-8D00D32D7615> /System/Library/Frameworks/AppKit.framework/Versions/C/AppKit",
  "       0x1c3064000 -        0x1c3069caf  libswiftCoreFoundation.dylib (2412) <45079B74-1B3F-3EE0-8331-5A36B71C3530> /usr/lib/swift/libswiftCoreFoundation.dylib",
].join("\n");

describe("nativeMainStack", () => {
  it("follows the main thread's busiest path past its idle run loop wait", () => {
    const stack = nativeMainStack(SAMPLED_REPORT);

    expect(stack?.frames.map((frame) => frame.function)).toEqual([
      "start",
      "-[NSApplication run]",
      "__CFRunLoopRun",
      "__CFRunLoopDoSources0",
      "uv_run",
      "sqlite3_step",
      "pread",
    ]);
    expect(stack?.frames.at(-1)?.instruction_addr).toBe("0x19247d000");
    expect({ samples: stack?.samples, busySamples: stack?.busySamples }).toEqual({
      samples: 1000,
      busySamples: 300,
    });
    expect(stack?.images.map((image) => [image.code_file, image.debug_id])).toEqual([
      ["Electron Framework", "4c4c4435-5555-3144-a1ab-1079e5cf281e"],
      ["libsystem_kernel.dylib", "f63bf418-8f75-34a4-aaf1-8caf2b9b6a05"],
      ["CoreFoundation", "727e905e-f344-3823-8e13-e7a096388321"],
      ["AppKit", "2688afbc-5c39-3132-bcf5-8d00d32d7615"],
    ]);
    expect(stack?.callGraph).not.toContain("heavy_worker_loop");
  });

  it("gives nothing for a main thread that only waited in its run loop", () => {
    const idle = SAMPLED_REPORT.split("\n")
      .filter((line) => !/DoSources0|uv_run|sqlite3_step|pread|sendEvent/.test(line))
      .join("\n")
      .replaceAll("1000 ", "700 ");

    expect(nativeMainStack(idle)).toBeUndefined();
  });
});
