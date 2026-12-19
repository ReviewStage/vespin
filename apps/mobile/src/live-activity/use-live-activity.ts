import { CLIENT_PLATFORM, clientHeaders } from "@repo/features/client-identity";
import {
  type LiveActivityContentState,
  liveActivityContentStateSchema,
} from "@repo/features/live-activity-wire";
import { MANAGER_FACE_CHARACTER, MANAGER_FACE_COLOR } from "@repo/features/manager-face";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { ACT_KIND } from "@repo/host/acts";
import { Schema } from "effect";
import { useCallback, useEffect, useRef, useState } from "react";
import { SERVICE_ORIGIN } from "../host/compose-mobile.js";
import { APP_VERSION, useHostActs } from "../host/host-provider.js";
import {
  LAUNCH_LIVE_ACTIVITY,
  type LaunchLiveActivity,
  launchLiveActivity,
  launchStubsAuthServer,
} from "../host/launch-arguments.js";
import { registeredPushDevice, useFixtureRun, usePushDeviceKey } from "../push-device.js";
import { type KeptPhone, liveActivityModule } from "./live-activity-module.js";

const FIXTURE_TURN_AGES = { REFRESH: 94_000, ACTIVITIES: 612_000, INVITES: 8_000 } as const;

const FIXTURE_DONE_STATE: LiveActivityContentState = { running: 0, waiting: 1, agents: [] };

function fixtureAgents(now: number): LiveActivityContentState["agents"] {
  return [
    {
      id: "fixture-live-activity-invites",
      title: "Resend expired invites",
      startedAt: now - FIXTURE_TURN_AGES.INVITES,
      harness: MODEL_PROVIDER.ANTHROPIC,
    },
    {
      id: "fixture-live-activity-refresh",
      title: "Fix the token refresh",
      startedAt: now - FIXTURE_TURN_AGES.REFRESH,
      harness: MODEL_PROVIDER.OPENAI,
    },
    {
      id: "fixture-live-activity-activities",
      title: "Add Live Activities",
      startedAt: now - FIXTURE_TURN_AGES.ACTIVITIES,
      harness: MODEL_PROVIDER.CURSOR,
    },
  ];
}

function fixtureContentState(now: number): LiveActivityContentState {
  const agents = fixtureAgents(now);

  return {
    running: 5,
    waiting: 1,
    agents,
    managers: [
      {
        id: "fixture-live-activity-release-manager",
        name: "Release manager",
        face: { character: MANAGER_FACE_CHARACTER.PLANET, color: MANAGER_FACE_COLOR.BLUE },
        working: 2,
        agents: agents.slice(1, 3),
        unlisted: 0,
      },
      {
        id: "fixture-live-activity-triage-manager",
        name: "Triage manager",
        face: {
          character: MANAGER_FACE_CHARACTER.GHOST,
          color: MANAGER_FACE_COLOR.PURPLE,
          emoji: "🧭",
        },
        working: 1,
      },
      {
        id: "fixture-live-activity-ios-engineer",
        name: "iOS engineer",
        face: {
          character: MANAGER_FACE_CHARACTER.GHOST,
          color: MANAGER_FACE_COLOR.TEAL,
          glyph: "smartphone",
        },
        working: 1,
      },
    ],
    unmanaged: agents.slice(0, 1),
  };
}

function fixtureOneState(now: number): LiveActivityContentState {
  return { running: 1, waiting: 0, agents: fixtureAgents(now).slice(0, 1) };
}

function encoded(state: LiveActivityContentState): string {
  return JSON.stringify(Schema.encodeSync(liveActivityContentStateSchema)(state));
}

const RELEASE_MANAGER_FACE = {
  character: MANAGER_FACE_CHARACTER.PLANET,
  color: MANAGER_FACE_COLOR.BLUE,
} as const;

const MINUTE = 60_000;

function fixtureAsk(now: number) {
  return {
    id: "fixture-ask-billing",
    title: "Merge the billing migration?",
    agent: "Release manager",
    face: RELEASE_MANAGER_FACE,
    askedAt: now - 3 * MINUTE,
  };
}

function optionAState(now: number): string {
  return JSON.stringify({
    running: 3,
    waiting: 2,
    agents: fixtureAgents(now),
    option: "a",
    ask: fixtureAsk(now),
  });
}

function optionBState(now: number): string {
  return JSON.stringify({
    running: 3,
    waiting: 1,
    agents: fixtureAgents(now),
    option: "b",
    done: 2,
    failed: 1,
    since: now - 133 * MINUTE,
    outcomes: [
      {
        id: "fixture-outcome-backfill",
        title: "Backfill the usage table",
        harness: MODEL_PROVIDER.OPENAI,
        endedAt: now - 6 * MINUTE,
        failed: true,
      },
      {
        id: "fixture-outcome-checkout",
        title: "Fix the flaky checkout test",
        harness: MODEL_PROVIDER.ANTHROPIC,
        endedAt: now - 14 * MINUTE,
        failed: false,
      },
      {
        id: "fixture-outcome-changelog",
        title: "Update the changelog",
        harness: MODEL_PROVIDER.CURSOR,
        endedAt: now - 41 * MINUTE,
        failed: false,
      },
    ],
  });
}

function optionCState(now: number): string {
  const ask = fixtureAsk(now);

  return JSON.stringify({
    running: 3,
    waiting: 2,
    agents: fixtureAgents(now),
    option: "c",
    headline: {
      kind: "ask",
      id: ask.id,
      title: ask.title,
      detail: ask.agent,
      face: ask.face,
      at: ask.askedAt,
    },
  });
}

function optionCFailedState(now: number): string {
  return JSON.stringify({
    running: 3,
    waiting: 0,
    agents: fixtureAgents(now),
    option: "c",
    headline: {
      kind: "failed",
      id: "fixture-outcome-backfill",
      title: "Backfill the usage table",
      detail: "The turn ended before the agent finished.",
      harness: MODEL_PROVIDER.OPENAI,
      at: now - 6 * MINUTE,
    },
  });
}

const FIXTURE_STATES: Record<
  LaunchLiveActivity,
  { readonly state: (now: number) => string; readonly copies: number }
> = {
  [LAUNCH_LIVE_ACTIVITY.WORKING]: { state: (now) => encoded(fixtureContentState(now)), copies: 1 },
  [LAUNCH_LIVE_ACTIVITY.ONE]: { state: (now) => encoded(fixtureOneState(now)), copies: 1 },
  [LAUNCH_LIVE_ACTIVITY.DONE]: { state: () => encoded(FIXTURE_DONE_STATE), copies: 1 },
  [LAUNCH_LIVE_ACTIVITY.OPTION_A]: { state: optionAState, copies: 1 },
  [LAUNCH_LIVE_ACTIVITY.OPTION_B]: { state: optionBState, copies: 1 },
  [LAUNCH_LIVE_ACTIVITY.OPTION_C]: { state: optionCState, copies: 1 },
  [LAUNCH_LIVE_ACTIVITY.OPTION_C_FAILED]: { state: optionCFailedState, copies: 1 },
  [LAUNCH_LIVE_ACTIVITY.OPTION_A_PAIR]: { state: optionAState, copies: 2 },
  [LAUNCH_LIVE_ACTIVITY.OPTION_B_PAIR]: { state: optionBState, copies: 2 },
  [LAUNCH_LIVE_ACTIVITY.OPTION_C_PAIR]: { state: optionCState, copies: 2 },
  [LAUNCH_LIVE_ACTIVITY.WORKING_PAIR]: {
    state: (now) => encoded(fixtureContentState(now)),
    copies: 2,
  },
};

async function startFixtureCopies(asked: LaunchLiveActivity): Promise<void> {
  const { state, copies } = FIXTURE_STATES[asked];
  await liveActivityModule.endAll();

  for (let copy = 0; copy < copies; copy += 1) {
    await liveActivityModule.startFixture(state(Date.now()));
  }
}

function logRefusal(answer: { readonly failure: string } | { readonly done: true }): void {
  if ("failure" in answer)
    console.error(`The service did not take the Live Activity's change: ${answer.failure}.`);
}

type EndedActivity = { readonly token: string | undefined };

type UseActivityTokensResult = {
  readonly start: string | undefined;
  readonly activity: string | undefined;
  readonly ends: readonly EndedActivity[];
  readonly told: (end: EndedActivity) => void;
};

function useActivityTokens(): UseActivityTokensResult {
  const [start, setStart] = useState<string | undefined>(undefined);
  const [activity, setActivity] = useState<string | undefined>(undefined);
  const [ends, setEnds] = useState<readonly EndedActivity[]>([]);
  useEffect(() => {
    const subscriptions = [
      liveActivityModule.addListener("onStartToken", ({ token }) => setStart(token)),
      liveActivityModule.addListener("onActivityToken", ({ token }) => setActivity(token)),
      liveActivityModule.addListener("onActivityEnded", ({ token }) => {
        setActivity((standing) => (standing === token ? undefined : standing));
        setEnds((waiting) => [...waiting, { token: token ?? undefined }]);
      }),
    ];

    return () => {
      for (const subscription of subscriptions) subscription.remove();
    };
  }, []);

  const told = useCallback(
    (end: EndedActivity) => setEnds((waiting) => waiting.filter((each) => each !== end)),
    [],
  );

  return { start, activity, ends, told };
}

export function useLiveActivity(signedIn: boolean): void {
  const acts = useHostActs();
  const fixture = useFixtureRun();
  const key = usePushDeviceKey();
  const { start, activity, ends, told } = useActivityTokens();
  const phone = signedIn ? key : undefined;
  useEffect(() => {
    if (phone === undefined || start === undefined) return;
    registeredPushDevice(acts, phone)
      .then(() =>
        acts[ACT_KIND.LIVE_ACTIVITY_START_TOKEN]({
          deviceToken: phone.token,
          environment: phone.environment,
          token: start,
        }),
      )
      .then(logRefusal, (cause: unknown) =>
        console.error("The Live Activity's push-to-start token was not sent.", cause),
      );
  }, [acts, phone, start]);
  useEffect(() => {
    if (phone === undefined || fixture) return undefined;
    const module = liveActivityModule;

    if (launchStubsAuthServer()) {
      module.keepPhone(null);

      return undefined;
    }

    const kept: KeptPhone = {
      origin: SERVICE_ORIGIN,
      deviceToken: phone.token,
      environment: phone.environment,
      headers: clientHeaders({ platform: CLIENT_PLATFORM.IOS, version: APP_VERSION }),
    };

    let live = true;
    registeredPushDevice(acts, phone).then(() => {
      if (live) module.keepPhone(JSON.stringify(kept));
    });

    return () => {
      live = false;
    };
  }, [acts, phone, fixture]);
  useEffect(() => {
    if (phone === undefined || activity === undefined) return;
    registeredPushDevice(acts, phone)
      .then(() =>
        acts[ACT_KIND.LIVE_ACTIVITY_TOKEN]({
          deviceToken: phone.token,
          environment: phone.environment,
          token: activity,
        }),
      )
      .then(logRefusal, (cause: unknown) =>
        console.error("The Live Activity's token was not sent.", cause),
      );
  }, [acts, phone, activity]);
  const telling = useRef(new Set<EndedActivity>());
  const missed = useRef(false);
  const [retries, setRetries] = useState(0);
  useEffect(() => {
    if (phone === undefined) return;

    const failed = () => {
      if (!missed.current) return;
      missed.current = false;
      setRetries((count) => count + 1);
    };

    for (const end of ends) {
      if (end.token === undefined && activity !== undefined) {
        told(end);
        continue;
      }

      if (telling.current.has(end)) {
        missed.current = true;
        continue;
      }

      telling.current.add(end);
      acts[ACT_KIND.LIVE_ACTIVITY_ENDED]({
        deviceToken: phone.token,
        environment: phone.environment,
        ...(end.token !== undefined && { activityToken: end.token }),
      }).then(
        (answer) => {
          logRefusal(answer);
          telling.current.delete(end);

          if ("failure" in answer) failed();
          else told(end);
        },
        (cause: unknown) => {
          console.error("The Live Activity's end was not told.", cause);
          telling.current.delete(end);
          failed();
        },
      );
    }
  }, [acts, phone, activity, ends, told, retries]);
  const wasSignedIn = useRef(false);
  useEffect(() => {
    if (wasSignedIn.current && !signedIn) {
      liveActivityModule.keepPhone(null);
      liveActivityModule
        .endAll()
        .catch((cause: unknown) => console.error("The Live Activity was not ended.", cause));
    }

    wasSignedIn.current = signedIn;
  }, [signedIn]);
  useEffect(() => {
    if (!fixture) return;

    const asked = launchLiveActivity();

    const started = asked === undefined ? liveActivityModule.endAll() : startFixtureCopies(asked);

    started.catch((cause: unknown) =>
      console.error("The fixture's Live Activity was not started or ended.", cause),
    );
  }, [fixture]);
}
