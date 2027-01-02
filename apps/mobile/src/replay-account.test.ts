import { PRODUCT_ACCOUNT_ACTION, PRODUCT_EVENT, type ProductEvent } from "@repo/features/analytics";
import { FEATURE_FLAG } from "@repo/features/feature-flags";
import { Schema } from "effect";
import { Settings } from "react-native";
import { beforeEach, describe, expect, it } from "vitest";
import { flagKeptOn, keepFlags } from "./kept-flags.js";
import { type NetworkContext, NO_NETWORK_CONTEXT } from "./network-context.js";
import { NO_POWER_CONTEXT, type PowerContext } from "./power-context.js";
import {
  type FollowedAccount,
  type ReplayClient,
  type RunningBundle,
  recordsReplay,
  replayClientOptions,
  replayFollower,
  screenNameOf,
} from "./replay-account.js";

const BUNDLE: RunningBundle = { ota_update_id: "update-2", ota_channel: "testflight" };

const ON_5G: NetworkContext = {
  network_type: "cellular",
  cellular_generation: "5g",
  internet_reachable: true,
  connection_expensive: true,
};

const ON_WIFI: NetworkContext = {
  network_type: "wifi",
  cellular_generation: null,
  internet_reachable: true,
  connection_expensive: false,
};

const HOT: PowerContext = { thermal_state: "serious", low_power_mode: true };

const COOL: PowerContext = { thermal_state: "nominal", low_power_mode: false };

const SHARES = () => true;

const KEPT_EVENTS = "waitingProductEvents";

const decodeKept = Schema.decodeUnknownSync(Schema.Struct({ lines: Schema.Array(Schema.String) }));

beforeEach(() => Settings.set({ [KEPT_EVENTS]: null }));

interface Device {
  loaded: boolean;
  distinctId: string;
  optedOut: boolean;
  workspace: string | undefined;
  everOptedIn: boolean;
  superProperties: Parameters<ReplayClient["register"]>[0];
  sessionProperties: Parameters<ReplayClient["registerForSession"]>[0];
  flagProperties: Parameters<ReplayClient["setPersonPropertiesForFlags"]>[0];
  flushes: number;
  readonly builds: unknown[];
  readonly networks: unknown[];
  readonly powers: unknown[];
  readonly identifiesSent: string[];
  readonly screensSent: string[];
  readonly captured: { name: string; distinctId: string; workspace: string | undefined }[];
}

function lateLoadingClient(stored: { distinctId: string; optedOut: boolean }) {
  const device: Device = {
    loaded: false,
    ...stored,
    workspace: undefined,
    identifiesSent: [],
    screensSent: [],
    captured: [],
    everOptedIn: false,
    flushes: 0,
    builds: [],
    networks: [],
    powers: [],
    superProperties: {},
    sessionProperties: {},
    flagProperties: {},
  };

  let load = () => {};

  const loading = new Promise<void>((resolve) => {
    load = () => {
      device.loaded = true;
      resolve();
    };
  });

  const client: ReplayClient = {
    get optedOut() {
      return device.optedOut;
    },
    setPersonPropertiesForFlags: (properties) => {
      device.flagProperties = properties;
    },
    resetPersonPropertiesForFlags: () => {
      device.flagProperties = {};
    },
    getDistinctId: () => (device.loaded ? device.distinctId : ""),
    reset: () => {
      device.distinctId = "anonymous";
      device.superProperties = {};
      device.workspace = undefined;
      device.sessionProperties = {};
      device.optedOut = true;
    },
    optIn: async () => {
      device.optedOut = false;
      device.everOptedIn = true;
    },
    optOut: async () => {
      device.optedOut = true;
    },
    identify: (distinctId) => {
      if (distinctId === undefined) return;
      device.distinctId = distinctId;
      device.identifiesSent.push(distinctId);
    },
    screen: async (name) => {
      device.screensSent.push(name);
    },
    group: (_type, workspaceId) => {
      device.workspace = workspaceId;
    },
    register: async (properties) => {
      device.superProperties = { ...device.superProperties, ...properties };
    },
    registerForSession: (properties) => {
      device.sessionProperties = { ...device.sessionProperties, ...properties };
    },
    flush: async () => {
      device.flushes += 1;
    },
    capture: (name, properties) => {
      if (device.optedOut) return;
      device.builds.push([properties?.app_version, properties?.ota_update_id]);
      const sent = { ...device.sessionProperties, ...properties };
      device.networks.push([sent["network_type"], sent["cellular_generation"]]);
      device.powers.push([sent["thermal_state"], sent["low_power_mode"]]);
      const { distinctId, workspace } = device;
      device.captured.push({ name, distinctId, workspace });
    },
  };

  return { client, opening: loading.then(() => client), device, load };
}

function sharing(accountId: string): FollowedAccount {
  return { accountId, sharing: true };
}

async function letPendingWorkRun(): Promise<void> {
  for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
}

describe("replayFollower", () => {
  it("keeps a returning member's identity when PostHog loads after the account is known", async () => {
    const { opening, device, load } = lateLoadingClient({
      distinctId: "account-1",
      optedOut: false,
    });

    const { follow } = replayFollower(opening, "1.2.3", BUNDLE, () => {}, SHARES);

    const followed = follow(sharing("account-1"));
    await letPendingWorkRun();
    load();
    await followed;

    expect(device).toMatchObject({ distinctId: "account-1", optedOut: false, identifiesSent: [] });
  });

  it("applies a sign-out and a quick sign-in as another account in order", async () => {
    const { opening, device, load } = lateLoadingClient({
      distinctId: "account-1",
      optedOut: false,
    });

    const { follow } = replayFollower(opening, "1.2.3", BUNDLE, () => {}, SHARES);

    void follow(undefined);
    const signedIn = follow(sharing("account-2"));
    await letPendingWorkRun();
    load();
    await signedIn;

    expect(device).toMatchObject({
      distinctId: "account-2",
      optedOut: false,
      identifiesSent: ["account-2"],
    });
  });

  it("keeps a returning member's flags, and lets them go for another account or a sign-out", async () => {
    const { opening, load } = lateLoadingClient({ distinctId: "account-1", optedOut: false });
    const { follow } = replayFollower(opening, "1.2.3", BUNDLE, () => {}, SHARES);

    load();
    keepFlags([FEATURE_FLAG.ACCOUNT_DATABASE]);
    await follow(sharing("account-1"));
    expect(flagKeptOn(FEATURE_FLAG.ACCOUNT_DATABASE)).toBe(true);

    await follow(sharing("account-2"));
    expect(flagKeptOn(FEATURE_FLAG.ACCOUNT_DATABASE)).toBe(false);

    keepFlags([FEATURE_FLAG.ACCOUNT_DATABASE]);
    await follow(undefined);
    expect(flagKeptOn(FEATURE_FLAG.ACCOUNT_DATABASE)).toBe(false);
  });

  it("never opts in for a sign-in withdrawn before PostHog loaded", async () => {
    const { opening, device, load } = lateLoadingClient({
      distinctId: "anonymous",
      optedOut: true,
    });

    const { follow } = replayFollower(opening, "1.2.3", BUNDLE, () => {}, SHARES);

    void follow(sharing("account-1"));
    const withdrawn = follow(undefined);

    await letPendingWorkRun();
    load();
    await withdrawn;

    expect(device).toMatchObject({ optedOut: true, everOptedIn: false, identifiesSent: [] });
  });

  it("reports a failed update and still applies the next one", async () => {
    const { client, device, load } = lateLoadingClient({
      distinctId: "account-1",
      optedOut: false,
    });

    const failure = new Error("opt-out failed");
    const reported: unknown[] = [];

    const { follow } = replayFollower(
      Promise.resolve({ ...client, optOut: () => Promise.reject(failure) }),
      "1.2.3",
      BUNDLE,
      (cause) => reported.push(cause),
      SHARES,
    );

    load();
    await follow(undefined);
    await follow(sharing("account-2"));

    expect(reported).toEqual([failure]);
    expect(device).toMatchObject({ distinctId: "account-2", optedOut: false });
  });
});

describe("product events", () => {
  const event = (name: ProductEvent["name"]): ProductEvent => ({
    name,
    at: 1,
    properties: { account_action: PRODUCT_ACCOUNT_ACTION.SIGN_OUT },
  });

  it("holds events until the member is known, then files them under account and workspace", async () => {
    const { opening, device, load } = lateLoadingClient({
      distinctId: "anonymous",
      optedOut: true,
    });

    const { capture, follow, showWorkspace } = replayFollower(
      opening,
      "1.2.3",
      BUNDLE,
      () => {},
      SHARES,
    );

    capture(event(PRODUCT_EVENT.ACCOUNT_SIGN_IN));
    void showWorkspace("workspace-1");
    const followed = follow(sharing("account-1"));
    load();
    await followed;
    await showWorkspace("workspace-2");
    capture(event(PRODUCT_EVENT.ACCOUNT_ACTION));

    expect(device.captured).toEqual([
      { name: "account:sign_in", distinctId: "account-1", workspace: "workspace-1" },
      { name: "account:action", distinctId: "account-1", workspace: "workspace-2" },
    ]);
  });

  it("names the running update and channel, again after a switch of account", async () => {
    const { opening, device, load } = lateLoadingClient({
      distinctId: "account-1",
      optedOut: false,
    });

    const { follow } = replayFollower(opening, "1.2.3", BUNDLE, () => {}, SHARES);

    load();
    await follow(sharing("account-1"));
    expect(device.superProperties).toEqual(BUNDLE);

    await follow(sharing("account-2"));
    expect(device.superProperties).toEqual(BUNDLE);
  });

  it("lets go of an update an earlier launch left once the shipped bundle runs", async () => {
    const { opening, device, load } = lateLoadingClient({
      distinctId: "account-1",
      optedOut: false,
    });

    device.superProperties = { ota_update_id: "update-1", ota_channel: "testflight" };

    const { follow } = replayFollower(
      opening,
      "1.2.3",
      { ...BUNDLE, ota_update_id: null },
      () => {},
      SHARES,
    );

    load();
    await follow(sharing("account-1"));

    expect(device.superProperties).toEqual({ ota_update_id: null, ota_channel: "testflight" });
  });

  it("names the network, again after a switch of account, and drops the 5G at once on wifi", async () => {
    const { opening, device, load } = lateLoadingClient({
      distinctId: "account-1",
      optedOut: false,
    });

    const { follow, showNetwork } = replayFollower(opening, "1.2.3", BUNDLE, () => {}, SHARES);

    showNetwork(ON_5G);
    load();
    await follow(sharing("account-1"));
    expect(device.sessionProperties).toMatchObject(ON_5G);

    await follow(sharing("account-2"));
    expect(device.sessionProperties).toMatchObject(ON_5G);

    showNetwork(ON_WIFI);
    expect(device.sessionProperties).toMatchObject(ON_WIFI);
  });

  it("names the power state, again after a switch of account, and follows it", async () => {
    const { opening, device, load } = lateLoadingClient({
      distinctId: "account-1",
      optedOut: false,
    });

    const { follow, showPower } = replayFollower(opening, "1.2.3", BUNDLE, () => {}, SHARES);

    showPower(HOT);
    load();
    await follow(sharing("account-1"));
    expect(device.sessionProperties).toMatchObject(HOT);

    await follow(sharing("account-2"));
    expect(device.sessionProperties).toMatchObject(HOT);

    showPower(COOL);
    expect(device.sessionProperties).toMatchObject(COOL);
  });

  it("names no network or power state once the member stops sharing usage data", async () => {
    const { opening, device, load } = lateLoadingClient({
      distinctId: "account-1",
      optedOut: false,
    });

    const { follow, showNetwork, showPower } = replayFollower(
      opening,
      "1.2.3",
      BUNDLE,
      () => {},
      SHARES,
    );

    load();
    showNetwork(ON_5G);
    showPower(HOT);
    await follow(sharing("account-1"));
    await follow({ accountId: "account-1", sharing: false });
    showNetwork(ON_WIFI);
    showPower(COOL);

    expect(device.sessionProperties).toEqual({ ...NO_NETWORK_CONTEXT, ...NO_POWER_CONTEXT });
  });

  it("never files an event held under one member under the next", async () => {
    const { opening, device, load } = lateLoadingClient({
      distinctId: "anonymous",
      optedOut: true,
    });

    const { capture, follow } = replayFollower(opening, "1.2.3", BUNDLE, () => {}, SHARES);

    void follow(sharing("account-1"));
    capture(event(PRODUCT_EVENT.ACCOUNT_ACTION));
    void follow(undefined);
    capture(event(PRODUCT_EVENT.ACCOUNT_SIGN_IN));
    const followed = follow(sharing("account-2"));
    load();
    await followed;

    expect(device.captured).toEqual([
      { name: "account:sign_in", distinctId: "account-2", workspace: undefined },
    ]);
  });

  it("never sends an event held when usage data was turned off", async () => {
    const { opening, device, load } = lateLoadingClient({
      distinctId: "anonymous",
      optedOut: true,
    });

    const { capture, dropWaiting, follow } = replayFollower(
      opening,
      "1.2.3",
      BUNDLE,
      () => {},
      SHARES,
    );

    load();
    capture(event(PRODUCT_EVENT.ACCOUNT_SIGN_IN));
    dropWaiting();
    expect(Settings.get(KEPT_EVENTS)).toBeNull();
    await follow(sharing("account-1"));

    expect(device.captured).toEqual([]);
    expect(device.flushes).toBe(0);
  });
});

describe("events of a launch that ended before PostHog opened", () => {
  const SIGNED_IN: ProductEvent = { name: PRODUCT_EVENT.ACCOUNT_SIGN_IN, at: 1, properties: {} };

  const endedEarly = (account?: FollowedAccount, sharesUsage = SHARES) => {
    const ended = replayFollower(new Promise(() => {}), "1.2.2", BUNDLE, () => {}, sharesUsage);

    if (account !== undefined) void ended.follow(account);

    return ended;
  };

  const nextLaunch = () => {
    const { opening, device, load } = lateLoadingClient({
      distinctId: "anonymous",
      optedOut: true,
    });

    load();

    const relaunched = replayFollower(
      opening,
      "1.2.3",
      { ...BUNDLE, ota_update_id: "update-3" },
      () => {},
      SHARES,
    );

    return { ...relaunched, device };
  };

  it("go out once from the next launch, flushed, ahead of its own and under their own build", async () => {
    endedEarly(sharing("account-1")).capture(SIGNED_IN);

    const { capture, device, follow } = nextLaunch();
    capture(SIGNED_IN);
    await follow(sharing("account-1"));

    expect(device.captured.map(({ distinctId }) => distinctId)).toEqual(["account-1", "account-1"]);
    expect(device.builds).toEqual([
      ["1.2.2", "update-2"],
      ["1.2.3", "update-3"],
    ]);
    expect(device.flushes).toBe(1);
    expect(Settings.get(KEPT_EVENTS)).toBeNull();

    const third = nextLaunch();
    await third.follow(sharing("account-1"));
    expect(third.device.captured).toEqual([]);
  });

  it("name the network they were counted on, not the next launch's", async () => {
    const ended = endedEarly(sharing("account-1"));
    ended.capture(SIGNED_IN);
    ended.showNetwork(ON_5G);
    ended.capture(SIGNED_IN);

    const { capture, device, follow, showNetwork } = nextLaunch();
    showNetwork(ON_WIFI);
    await follow(sharing("account-1"));
    capture(SIGNED_IN);

    expect(device.networks).toEqual([
      [null, null],
      ["cellular", "5g"],
      ["wifi", null],
    ]);
  });

  it("name the power state they were counted in, not the next launch's", async () => {
    const ended = endedEarly(sharing("account-1"));
    ended.capture(SIGNED_IN);
    ended.showPower(HOT);
    ended.capture(SIGNED_IN);

    const { capture, device, follow, showPower } = nextLaunch();
    showPower(COOL);
    await follow(sharing("account-1"));
    capture(SIGNED_IN);

    expect(device.powers).toEqual([
      [null, null],
      ["serious", true],
      ["nominal", false],
    ]);
  });

  it("go to whoever the next launch finds, when none was known yet", async () => {
    endedEarly().capture(SIGNED_IN);

    const { device, follow } = nextLaunch();
    await follow(sharing("account-1"));

    expect(device.captured).toHaveLength(1);
  });

  it.each([
    ["another member", sharing("account-2")],
    ["nobody signed in", undefined],
    ["the member, no longer sharing usage data", { accountId: "account-1", sharing: false }],
  ])("are deleted unsent when the next launch finds %s", async (_, found) => {
    endedEarly(sharing("account-1")).capture(SIGNED_IN);
    expect(Settings.get(KEPT_EVENTS)).toMatchObject({ accountId: "account-1" });

    const { device, follow } = nextLaunch();
    await follow(found);

    expect(Settings.get(KEPT_EVENTS)).toBeNull();
    await follow(sharing("account-1"));
    expect(device.captured).toEqual([]);
  });

  it("are deleted as soon as the member signs out", () => {
    const { capture, follow } = endedEarly(sharing("account-1"));

    capture(SIGNED_IN);
    void follow(undefined);

    expect(Settings.get(KEPT_EVENTS)).toBeNull();
  });

  it("are never kept while usage data is off", () => {
    endedEarly(undefined, () => false).capture(SIGNED_IN);

    expect(Settings.get(KEPT_EVENTS)).toBeNull();
  });

  it("stop being kept at 200, over every launch", async () => {
    for (let launch = 0; launch < 3; launch += 1) {
      const { capture } = endedEarly();

      for (let count = 0; count < 90; count += 1) capture(SIGNED_IN);
    }

    const { device, follow } = nextLaunch();
    await follow(sharing("account-1"));

    expect(device.captured).toHaveLength(200);
  });

  it("lose only the lines that are broken or name no product event", async () => {
    endedEarly().capture(SIGNED_IN);
    const build = { app_version: "1.2.2", ...BUNDLE };
    const { lines } = decodeKept(Settings.get(KEPT_EVENTS));

    Settings.set({
      [KEPT_EVENTS]: {
        lines: [
          "{",
          "null",
          JSON.stringify({ event: { ...SIGNED_IN, name: "unheard:of" }, build }),
          JSON.stringify({ event: SIGNED_IN }),
          ...lines,
        ],
      },
    });

    const { device, follow } = nextLaunch();
    await follow(sharing("account-1"));

    expect(device.captured.map(({ name }) => name)).toEqual([PRODUCT_EVENT.ACCOUNT_SIGN_IN]);
  });

  it.each([["text"], [7], [[]], [{ lines: "text" }], [{ lines: [1] }]])(
    "read as none when what is kept is %j, and new ones are kept over it",
    async (kept) => {
      Settings.set({ [KEPT_EVENTS]: kept });

      endedEarly().capture(SIGNED_IN);
      const { device, follow } = nextLaunch();
      await follow(sharing("account-1"));

      expect(device.captured).toHaveLength(1);
    },
  );
});

describe("a member who does not share usage data", () => {
  it("is known to PostHog for flags, and sends only the enrollment they turn on", async () => {
    const { opening, device, load } = lateLoadingClient({
      distinctId: "anonymous",
      optedOut: true,
    });

    const { capture, enroll, follow, showScreen, showWorkspace } = replayFollower(
      opening,
      "1.2.3",
      BUNDLE,
      () => {},
      SHARES,
    );

    load();
    await follow({ accountId: "account-1", sharing: false });
    await showScreen("/settings");
    await showWorkspace("workspace-1");
    expect(device).toMatchObject({ distinctId: "account-1", everOptedIn: false });

    await enroll("inbox-views", true);
    capture({ name: PRODUCT_EVENT.ACCOUNT_ACTION, at: 1, properties: {} });

    expect(device.screensSent).toEqual([]);
    expect(device.captured).toEqual([
      { name: "$feature_enrollment_update", distinctId: "account-1", workspace: undefined },
    ]);
    expect(device).toMatchObject({
      optedOut: true,
      flagProperties: { "$feature_enrollment/inbox-views": true },
    });
  });
});

describe("replay screens", () => {
  it("names a screen only once the member is opted in, and stops at sign-out", async () => {
    const { opening, device, load } = lateLoadingClient({
      distinctId: "anonymous",
      optedOut: true,
    });

    const { follow, showScreen } = replayFollower(opening, "1.2.3", BUNDLE, () => {}, SHARES);

    void showScreen("/sign-in");
    void showScreen("/tasks");
    load();
    await follow(sharing("account-1"));
    await showScreen("/tasks/[id]");
    await follow(undefined);
    await showScreen("/settings");

    expect(device.screensSent).toEqual(["/tasks", "/tasks/[id]"]);
  });

  it("names no screen once a sign-out is asked for, before it runs", async () => {
    const { opening, device, load } = lateLoadingClient({
      distinctId: "anonymous",
      optedOut: true,
    });

    const { follow, showScreen } = replayFollower(opening, "1.2.3", BUNDLE, () => {}, SHARES);

    load();
    await follow(sharing("account-1"));
    const shown = showScreen("/tasks/[id]");
    const signedIn = follow(sharing("account-2"));
    void follow(undefined);
    await shown;
    await signedIn;

    expect(device.screensSent).toEqual([]);
  });

  it("names no screen after a failed account switch", async () => {
    const { client, device, load } = lateLoadingClient({ distinctId: "anonymous", optedOut: true });

    let optIns = 0;

    const failingSecondOptIn = () => {
      optIns += 1;

      return optIns === 1 ? client.optIn() : Promise.reject(new Error("opt-in failed"));
    };

    const { follow, showScreen } = replayFollower(
      Promise.resolve({ ...client, optIn: failingSecondOptIn }),
      "1.2.3",
      BUNDLE,
      () => {},
      SHARES,
    );

    load();
    await follow(sharing("account-1"));
    await follow(sharing("account-2"));
    await showScreen("/settings");

    expect(device.screensSent).toEqual([]);
  });

  it("names a screen once when the account and the route change together", async () => {
    const { opening, device, load } = lateLoadingClient({
      distinctId: "anonymous",
      optedOut: true,
    });

    const { follow, showScreen } = replayFollower(opening, "1.2.3", BUNDLE, () => {}, SHARES);

    load();
    const followed = follow(sharing("account-1"));
    const shown = showScreen("/tasks");
    await followed;
    await shown;

    expect(device.screensSent).toEqual(["/tasks"]);
  });
});

describe("screenNameOf", () => {
  it.each([
    [["(app)", "(tabs)", "(agents,tasks,automations,search)", "tasks", "[id]"], "/tasks/[id]"],
    [
      [
        "(app)",
        "(tabs)",
        "(agents,tasks,automations,search)",
        "agents",
        "[id]",
        "thread",
        "[root]",
      ],
      "/agents/[id]/thread/[root]",
    ],
    [["(app)", "settings", "account"], "/settings/account"],
    [["(app)"], "/"],
  ])("names %j by its route template, without groups", (segments, name) => {
    expect(screenNameOf(segments)).toBe(name);
  });
});

describe("recordsReplay", () => {
  const releasedLaunch = {
    projectApiKey: "phc_project",
    development: false,
    released: true,
    stubsServer: false,
  } as const;

  it("records a released build's live launch", () => {
    expect(recordsReplay(releasedLaunch)).toBe(true);
  });

  it.each([
    ["a build with no project key", { projectApiKey: "" }],
    ["a development build", { development: true }],
    ["an unreleased simulator build", { released: false }],
    ["a launch against the stub account server or a fixture", { stubsServer: true }],
  ])("records nothing from %s", (_, change) => {
    expect(recordsReplay({ ...releasedLaunch, ...change })).toBe(false);
  });
});

describe("replayClientOptions", () => {
  it("counts app opens, and records no log and no network request, whose whole address PostHog would keep", () => {
    expect(replayClientOptions(SHARES)).toEqual({
      host: "https://vespin.dev/k7x2",
      defaultOptIn: false,
      captureAppLifecycleEvents: true,
      before_send: expect.any(Function),
      disableSurveys: true,
      personProfiles: "always",
      enableSessionReplay: true,
      sessionReplayConfig: {
        maskAllTextInputs: true,
        maskAllImages: true,
        maskAllSandboxedViews: true,
        iOSCaptureMethod: "gpu",
        screenshotScale: 0.67,
        captureLog: false,
        captureNetworkTelemetry: false,
      },
    });
  });

  it("drops the link that launched the app, which can hold a member's words or a connect code", () => {
    const opened = {
      event: "Application Opened",
      properties: {
        from_background: false,
        url: "vespin://message-chief?words=a%20private%20plan",
        $app_build: "112",
      },
    };

    expect(replayClientOptions(SHARES).before_send(opened)).toEqual({
      event: "Application Opened",
      properties: { from_background: false, $app_build: "112" },
    });
  });

  it("sends no lifecycle event once usage data is off, and still sends a beta opt-in", () => {
    const { before_send } = replayClientOptions(() => false);
    const enrolled = { event: "$feature_enrollment_update", properties: { $feature_flag: "beta" } };

    expect(before_send({ event: "Application Opened", properties: {} })).toBeNull();
    expect(before_send({ event: "Application Backgrounded", properties: {} })).toBeNull();
    expect(before_send(enrolled)).toEqual(enrolled);
  });
});
