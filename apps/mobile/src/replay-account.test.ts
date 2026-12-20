import { describe, expect, it } from "vitest";
import { type ReplayClient, recordsReplay, replayFollower } from "./replay-account.js";

function lateLoadingClient(stored: { distinctId: string; optedOut: boolean }) {
  const identifiesSent: string[] = [];
  const device = { loaded: false, ...stored, identifiesSent, everOptedIn: false };

  let load = () => {};

  const loading = new Promise<void>((resolve) => {
    load = () => {
      device.loaded = true;
      resolve();
    };
  });

  const client: ReplayClient = {
    ready: () => loading,
    getDistinctId: () => (device.loaded ? device.distinctId : ""),
    reset: () => {
      device.distinctId = "anonymous";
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
  };

  return { client, device, load };
}

async function letPendingWorkRun(): Promise<void> {
  for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
}

describe("replayFollower", () => {
  it("keeps a returning member's identity when PostHog loads after the account is known", async () => {
    const { client, device, load } = lateLoadingClient({
      distinctId: "account-1",
      optedOut: false,
    });

    const follow = replayFollower(client, () => {});

    const followed = follow("account-1");
    await letPendingWorkRun();
    load();
    await followed;

    expect(device).toMatchObject({ distinctId: "account-1", optedOut: false, identifiesSent: [] });
  });

  it("applies a sign-out and a quick sign-in as another account in order", async () => {
    const { client, device, load } = lateLoadingClient({
      distinctId: "account-1",
      optedOut: false,
    });

    const follow = replayFollower(client, () => {});

    void follow(undefined);
    const signedIn = follow("account-2");
    await letPendingWorkRun();
    load();
    await signedIn;

    expect(device).toMatchObject({
      distinctId: "account-2",
      optedOut: false,
      identifiesSent: ["account-2"],
    });
  });

  it("never opts in for a sign-in withdrawn before PostHog loaded", async () => {
    const { client, device, load } = lateLoadingClient({ distinctId: "anonymous", optedOut: true });
    const follow = replayFollower(client, () => {});

    void follow("account-1");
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

    const follow = replayFollower({ ...client, optOut: () => Promise.reject(failure) }, (cause) =>
      reported.push(cause),
    );

    load();
    await follow(undefined);
    await follow("account-2");

    expect(reported).toEqual([failure]);
    expect(device).toMatchObject({ distinctId: "account-2", optedOut: false });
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
