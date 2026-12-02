/**
 * use-live-activity.ts -- the app's side of the Live Activity of the member's running agents: its tokens and its end told to the service, and, on a fixture run, an activity of the fixture's own.
 *
 * The service starts, updates, and ends the activity by push, and the
 * widget extension draws it (`live-activity/`), so the app's part is small.
 * The service pushes to two tokens ActivityKit hands the phone: its
 * push-to-start token, and the update token of the activity standing. Each
 * is sent through the host once the account signed in holds the phone
 * (`registeredPushDevice`), since the service names the phone by its APNs
 * token, and the latest of each again on every launch, since iOS may hand a
 * new one, the native module's kept tokens among them; the phone is kept in
 * the native module too, so a token iOS hands while the app is woken in the
 * background goes from Swift before the host is up; an activity ended or dismissed on the phone is told too, with
 * its own token, so the service clears that token alone and push-to-starts
 * a fresh activity next time, and a sign-out ends it on the phone. A fixture run, which no push reaches, starts an
 * activity of the fixture's content state where its launch asks for one
 * (`-liveActivity true`, as `maestro/live-activity.yaml` launches, or
 * `-liveActivity one`, as `maestro/live-activity-one.yaml` does), so a
 * flow can shoot the Dynamic Island and the Lock Screen, and ends any
 * activity otherwise, so none outlasts its flow.
 */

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
} from "../host/launch-arguments.js";
import { registeredPushDevice, useFixtureRun, usePushDeviceKey } from "../push-device.js";
import { type KeptPhone, liveActivityModule } from "./live-activity-module.js";

/** How long ago each of the fixture's agents began its turn, so its timers read as a working afternoon. */
const FIXTURE_TURN_AGES = { REFRESH: 94_000, ACTIVITIES: 612_000, INVITES: 8_000 } as const;

/** The fixture's activity once none works, as the service's end leaves it: none running, none listed, and the working fixture's one ask still waiting, so both of the header's labels stand where they stood. */
const FIXTURE_DONE_STATE: LiveActivityContentState = { running: 0, waiting: 1, agents: [] };

/** The fixture's three agents, the newest turn first, each in a harness of its own so the shots draw each kind of tile, as of `now`. */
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

/**
 * The fixture's activity: four agents working and one ask waiting, under
 * the inbox fixture's Managers in their faces, one wearing an emoji in its
 * place, and the newest agent under none in a row of its own.
 */
function fixtureContentState(now: number): LiveActivityContentState {
  const agents = fixtureAgents(now);

  return {
    running: 4,
    waiting: 1,
    agents,
    managers: [
      {
        id: "fixture-live-activity-release-manager",
        name: "Release manager",
        face: { character: MANAGER_FACE_CHARACTER.PLANET, color: MANAGER_FACE_COLOR.BLUE },
        working: 2,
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
    ],
    unmanaged: agents.slice(0, 1),
  };
}

/** The fixture's activity with its newest agent alone working, under no Manager, and no ask waiting, as of `now`, so the header stands without its asks, the compact island with its count, and the row as a member with no Managers sees it. */
function fixtureOneState(now: number): LiveActivityContentState {
  return { running: 1, waiting: 0, agents: fixtureAgents(now).slice(0, 1) };
}

/** The fixture's activity each `-liveActivity` asks for, as of `now`. */
const FIXTURE_STATES: Record<LaunchLiveActivity, (now: number) => LiveActivityContentState> = {
  [LAUNCH_LIVE_ACTIVITY.WORKING]: fixtureContentState,
  [LAUNCH_LIVE_ACTIVITY.ONE]: fixtureOneState,
  [LAUNCH_LIVE_ACTIVITY.DONE]: () => FIXTURE_DONE_STATE,
};

/** Logs what the service did not take of a token or an end; the next launch tells it again. */
function logRefusal(answer: { readonly failure: string } | { readonly done: true }): void {
  if ("failure" in answer)
    console.error(`The service did not take the Live Activity's change: ${answer.failure}.`);
}

/** An activity that ended on the phone and is not yet told: its update token, or none where it never handed one. */
type EndedActivity = { readonly token: string | undefined };

type UseActivityTokensResult = {
  readonly start: string | undefined;
  readonly activity: string | undefined;
  readonly ends: readonly EndedActivity[];
  readonly told: (end: EndedActivity) => void;
};

/** The latest push-to-start token and activity token ActivityKit handed this launch, the activity's none once it ends, and the ends not yet told. */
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

/** The Live Activity's tokens and end told to the service while an account is signed in, and a fixture run's own activity started or ended once a launch. */
export function useLiveActivity(signedIn: boolean): void {
  const acts = useHostActs();
  const fixture = useFixtureRun();
  const key = usePushDeviceKey();
  const { start, activity, ends, told } = useActivityTokens();
  // The phone each token is sent beside, once an account is signed in and iOS has handed its APNs token.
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

    const kept: KeptPhone = {
      origin: SERVICE_ORIGIN,
      deviceToken: phone.token,
      environment: phone.environment,
      headers: clientHeaders({ platform: CLIENT_PLATFORM.IOS, version: APP_VERSION }),
    };

    // Note that the phone is kept once the service holds it, so a token sent from Swift names a phone the service knows, and never after a sign-out already forgot it.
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
  // The ends sent and not yet answered, so a render while one is out never sends it twice.
  const telling = useRef(new Set<EndedActivity>());
  // Whether a change came while an end was out, and a count bumped to tell the ends again once one fails after it.
  const missed = useRef(false);
  const [retries, setRetries] = useState(0);
  useEffect(() => {
    if (phone === undefined) return;

    // Note that a failure retries only after a change it ran over, so a service that refuses never loops.
    const failed = () => {
      if (!missed.current) return;
      missed.current = false;
      setRetries((count) => count + 1);
    };

    for (const end of ends) {
      // Note that an end naming no token would clear whatever activity stands, so it is dropped while a newer one does.
      if (end.token === undefined && activity !== undefined) {
        told(end);
        continue;
      }

      if (telling.current.has(end)) {
        missed.current = true;
        continue;
      }

      telling.current.add(end);
      // Note that the end names its own token, so the service clears it alone, and a late one never clears a newer activity's.
      acts[ACT_KIND.LIVE_ACTIVITY_ENDED]({
        deviceToken: phone.token,
        environment: phone.environment,
        ...(end.token !== undefined && { activityToken: end.token }),
      }).then(
        (answer) => {
          logRefusal(answer);
          telling.current.delete(end);

          // An end the service did not take waits for the phone's next change.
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
    // Note that `retries` is followed only to tell the ends again; its value is not read.
  }, [acts, phone, activity, ends, told, retries]);
  // Whether an account was signed in at the last render, so a sign-out is told from a launch still reading the account.
  const wasSignedIn = useRef(false);
  useEffect(() => {
    // Note that a sign-out ends the activity on the phone, so none of the account's agents stay on the Lock Screen after it, and forgets the phone, so Swift sends no token for the account signed out of.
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

    // Note that the state is encoded through the service's own Schema, so the widget decodes the bytes a push would carry.
    const started =
      asked === undefined
        ? liveActivityModule.endAll()
        : liveActivityModule.startFixture(
            JSON.stringify(
              Schema.encodeSync(liveActivityContentStateSchema)(FIXTURE_STATES[asked](Date.now())),
            ),
          );

    started.catch((cause: unknown) =>
      console.error("The fixture's Live Activity was not started or ended.", cause),
    );
  }, [fixture]);
}
