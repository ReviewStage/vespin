import { PRODUCT_EVENT, type ProductEvent } from "@repo/features/analytics";
import { FEATURE_FLAG } from "@repo/features/feature-flags";
import { describe, expect, it } from "vitest";
import { flagKeptOn, keepFlags } from "./kept-flags.js";
import { type NetworkContext, NO_NETWORK_CONTEXT } from "./network-context.js";
import {
  type FollowedAccount,
  type ReplayClient,
  type RunningBundle,
  recordsReplay,
  replayFollower,
  SESSION_REPLAY_CONFIG,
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

interface Device {
  loaded: boolean;
  distinctId: string;
  optedOut: boolean;
  workspace: string | undefined;
  everOptedIn: boolean;
  superProperties: Parameters<ReplayClient["register"]>[0];
  sessionProperties: Parameters<ReplayClient["registerForSession"]>[0];
  flagProperties: Parameters<ReplayClient["setPersonPropertiesForFlags"]>[0];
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
    capture: (name) => {
      if (device.optedOut) return;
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

    const { follow } = replayFollower(opening, "1.2.3", BUNDLE, () => {});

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

    const { follow } = replayFollower(opening, "1.2.3", BUNDLE, () => {});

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
    const { follow } = replayFollower(opening, "1.2.3", BUNDLE, () => {});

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

    const { follow } = replayFollower(opening, "1.2.3", BUNDLE, () => {});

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
    );

    load();
    await follow(undefined);
    await follow(sharing("account-2"));

    expect(reported).toEqual([failure]);
    expect(device).toMatchObject({ distinctId: "account-2", optedOut: false });
  });
});

describe("product events", () => {
  const event = (name: ProductEvent["name"]): ProductEvent => ({ name, at: 1, properties: {} });

  it("holds events until the member is known, then files them under account and workspace", async () => {
    const { opening, device, load } = lateLoadingClient({
      distinctId: "anonymous",
      optedOut: true,
    });

    const { capture, follow, showWorkspace } = replayFollower(opening, "1.2.3", BUNDLE, () => {});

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

    const { follow } = replayFollower(opening, "1.2.3", BUNDLE, () => {});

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
    );

    load();
    await follow(sharing("account-1"));

    expect(device.superProperties).toEqual({ ota_update_id: null, ota_channel: "testflight" });
  });

  it("names the network, again after a switch of account, and drops the 5G once on wifi", async () => {
    const { opening, device, load } = lateLoadingClient({
      distinctId: "account-1",
      optedOut: false,
    });

    const { follow, showNetwork } = replayFollower(opening, "1.2.3", BUNDLE, () => {});

    void showNetwork(ON_5G);
    load();
    await follow(sharing("account-1"));
    expect(device.sessionProperties).toEqual(ON_5G);

    await follow(sharing("account-2"));
    expect(device.sessionProperties).toEqual(ON_5G);

    await showNetwork(ON_WIFI);
    expect(device.sessionProperties).toEqual(ON_WIFI);
  });

  it("names no network once the member stops sharing usage data", async () => {
    const { opening, device, load } = lateLoadingClient({
      distinctId: "account-1",
      optedOut: false,
    });

    const { follow, showNetwork } = replayFollower(opening, "1.2.3", BUNDLE, () => {});

    load();
    await showNetwork(ON_5G);
    await follow(sharing("account-1"));
    await follow({ accountId: "account-1", sharing: false });
    await showNetwork(ON_WIFI);

    expect(device.sessionProperties).toEqual(NO_NETWORK_CONTEXT);
  });

  it("never files an event held under one member under the next", async () => {
    const { opening, device, load } = lateLoadingClient({
      distinctId: "anonymous",
      optedOut: true,
    });

    const { capture, follow } = replayFollower(opening, "1.2.3", BUNDLE, () => {});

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

    const { capture, dropWaiting, follow } = replayFollower(opening, "1.2.3", BUNDLE, () => {});

    load();
    capture(event(PRODUCT_EVENT.ACCOUNT_SIGN_IN));
    dropWaiting();
    await follow(sharing("account-1"));

    expect(device.captured).toEqual([]);
  });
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

    const { follow, showScreen } = replayFollower(opening, "1.2.3", BUNDLE, () => {});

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

    const { follow, showScreen } = replayFollower(opening, "1.2.3", BUNDLE, () => {});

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

    const { follow, showScreen } = replayFollower(opening, "1.2.3", BUNDLE, () => {});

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

describe("SESSION_REPLAY_CONFIG", () => {
  it("masks all text, media, and system views, each where it is drawn", () => {
    expect(SESSION_REPLAY_CONFIG).toMatchObject({
      maskAllTextInputs: true,
      maskAllImages: true,
      maskAllSandboxedViews: true,
      iOSCaptureMethod: "gpu",
    });
  });

  it("captures at two thirds of native resolution", () => {
    expect(SESSION_REPLAY_CONFIG.screenshotScale).toBe(0.67);
  });
});
