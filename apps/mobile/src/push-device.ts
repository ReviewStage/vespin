import { signedInAccountId } from "@repo/credentials/snapshot";
import { PUSH_NOTIFY_REFUSED } from "@repo/features/push-device-model";
import {
  PUSH_ENVIRONMENT,
  PUSH_NOTIFY,
  type PushDeviceStatusAnswer,
  type PushEnvironment,
  type PushNotify,
  pushDeviceStatusAnswerSchema,
} from "@repo/features/push-device-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { ActPortClient } from "@repo/host/contract";
import { useMutation, useMutationState, useQuery, useQueryClient } from "@tanstack/react-query";
import { Option, Predicate, Schema } from "effect";
import Constants from "expo-constants";
import {
  addPushTokenListener,
  type DevicePushToken,
  getDevicePushTokenAsync,
} from "expo-notifications";
import { useEffect, useRef, useState } from "react";
import { Settings } from "react-native";
import { appStateQuery } from "./host/app-state-query.js";
import { useHostActs } from "./host/host-provider.js";
import {
  NOTIFICATION_STANDING,
  type NotificationStanding,
  useNotificationPermission,
} from "./notification-permission.js";
import { useWrite } from "./use-write.js";

const BUILD_ENVIRONMENT: PushEnvironment = __DEV__
  ? PUSH_ENVIRONMENT.SANDBOX
  : PUSH_ENVIRONMENT.PRODUCTION;

const FIXTURE_PUSH_TOKEN = "f1".repeat(32);

export interface PushDeviceKey {
  readonly token: string;
  readonly environment: PushEnvironment;
}

let tokenRead: Promise<PushDeviceKey | undefined> | undefined;

let keyRead: PushDeviceKey | undefined;

let tokenFollowed = false;

const keyHeard = new Set<(key: PushDeviceKey) => void>();

const FIXTURE_KEY: PushDeviceKey = { token: FIXTURE_PUSH_TOKEN, environment: BUILD_ENVIRONMENT };

function keyOf(token: DevicePushToken): PushDeviceKey | undefined {
  return Predicate.isString(token.data) && token.data !== ""
    ? { token: token.data, environment: BUILD_ENVIRONMENT }
    : undefined;
}

function followDeviceKey(): void {
  if (tokenFollowed) return;
  tokenFollowed = true;
  addPushTokenListener((token) => {
    const key = keyOf(token);

    if (key === undefined || key.token === keyRead?.token) return;
    keyRead = key;
    tokenRead = Promise.resolve(key);

    for (const heard of keyHeard) heard(key);
  });
}

function readDeviceKey(fixture: boolean): Promise<PushDeviceKey | undefined> {
  if (fixture) return Promise.resolve(FIXTURE_KEY);
  followDeviceKey();
  tokenRead ??= getDevicePushTokenAsync().then(
    (token) => {
      keyRead = keyOf(token) ?? keyRead;

      return keyRead;
    },
    (cause: unknown) => {
      tokenRead = undefined;
      console.error("The phone's push token could not be read.", cause);

      return undefined;
    },
  );

  return tokenRead;
}

export function useFixtureRun(): boolean {
  const { data: fixture = false } = useQuery({
    ...appStateQuery,
    select: (state) => state.run.fixtureMode,
  });

  return fixture;
}

export function notificationsAllowed(
  fixture: boolean,
  standing: NotificationStanding | undefined,
): boolean {
  return fixture || standing === NOTIFICATION_STANDING.ALLOWED;
}

export function usePushDeviceKey(): PushDeviceKey | undefined {
  const { standing } = useNotificationPermission();
  const fixture = useFixtureRun();
  const [key, setKey] = useState<PushDeviceKey | undefined>(undefined);
  const allowed = notificationsAllowed(fixture, standing);
  useEffect(() => {
    if (!allowed) return undefined;
    let live = true;
    readDeviceKey(fixture).then((read) => {
      if (live) setKey(read);
    });
    keyHeard.add(setKey);

    return () => {
      live = false;
      keyHeard.delete(setKey);
    };
  }, [allowed, fixture]);

  return allowed ? key : undefined;
}

let registration: { readonly token: string; readonly done: Promise<void> } | undefined;

let lastRegister: Promise<void> = Promise.resolve();

export function registeredPushDevice(acts: ActPortClient, key: PushDeviceKey): Promise<void> {
  const bundleId = Constants.expoConfig?.ios?.bundleIdentifier;

  if (bundleId === undefined) return Promise.resolve();

  if (registration?.token === key.token) return registration.done;

  const done = lastRegister
    .then(() => acts[ACT_KIND.PUSH_DEVICE_REGISTER]({ ...key, bundleId }))
    .then(
      (answer) => {
        if ("failure" in answer) registration = undefined;
      },
      (cause: unknown) => {
        registration = undefined;
        console.error("The phone was not registered for notifications.", cause);
      },
    );

  registration = { token: key.token, done };
  lastRegister = done;

  return done;
}

export function usePushRegistration(signedIn: boolean): void {
  const acts = useHostActs();
  const key = usePushDeviceKey();
  useEffect(() => {
    if (!signedIn) {
      registration = undefined;

      return;
    }

    if (key === undefined) return;
    registeredPushDevice(acts, key).catch(() => undefined);
  }, [acts, signedIn, key]);
}

export function unregisterPushDevice(acts: ActPortClient, fixture: boolean): Promise<void> {
  registration = undefined;

  const done = lastRegister.then(() => {
    const key = fixture ? FIXTURE_KEY : keyRead;

    if (key === undefined) return undefined;

    return acts[ACT_KIND.PUSH_DEVICE_UNREGISTER](key).then(
      () => undefined,
      (cause: unknown) => console.error("The phone was not unregistered.", cause),
    );
  });

  lastRegister = done;

  return done;
}

export function reregisterPushDevice(acts: ActPortClient, fixture: boolean): Promise<void> {
  const key = fixture ? FIXTURE_KEY : keyRead;

  return key === undefined ? Promise.resolve() : registeredPushDevice(acts, key);
}

type UsePushDeviceStandingResult = {
  readonly standing: PushDeviceStatusAnswer | undefined;
  readonly choose: (notify: PushNotify) => void;
};

const PUSH_STANDING_QUERY = "push-device-standing";

/** The defaults key the last standing read is kept under; a new shape takes a new key, never this one. */
const KEPT_STANDING_KEY = "pushStanding.v1";

/** The last standing the service answered, with the account and token it was read for. */
const keptStandingSchema = Schema.Struct({
  accountId: Schema.String,
  token: Schema.String,
  standing: pushDeviceStatusAnswerSchema,
});

/** The standing kept for `accountId`'s phone under `token`; none where nothing readable is kept for them both, which falls back to the service's read. */
function keptStanding(
  accountId: string | undefined,
  token: string | undefined,
): PushDeviceStatusAnswer | undefined {
  if (accountId === undefined || token === undefined) return undefined;

  return Option.match(
    Schema.decodeUnknownOption(keptStandingSchema)(Settings.get(KEPT_STANDING_KEY)),
    {
      onNone: () => undefined,
      onSome: (kept) =>
        kept.accountId === accountId && kept.token === token ? kept.standing : undefined,
    },
  );
}

/** Keeps `standing` as `accountId`'s phone's under `token`, over whatever was kept before. */
function keepStanding(accountId: string, token: string, standing: PushDeviceStatusAnswer): void {
  Settings.set({
    [KEPT_STANDING_KEY]: Schema.encodeSync(keptStandingSchema)({ accountId, token, standing }),
  });
}

/** Forgets the kept standing when the account signs out, as the host's stores go with the account's folder, so no standing outlasts its account in the phone's defaults. */
export function useKeptStandingSignOut(signedIn: boolean): void {
  const wasSignedIn = useRef(signedIn);

  useEffect(() => {
    if (wasSignedIn.current && !signedIn) Settings.set({ [KEPT_STANDING_KEY]: null });
    wasSignedIn.current = signedIn;
  }, [signedIn]);
}

export function usePushDeviceStanding(key: PushDeviceKey | undefined): UsePushDeviceStandingResult {
  const acts = useHostActs();
  const write = useWrite();
  const queries = useQueryClient();

  const { data: accountId } = useQuery({
    ...appStateQuery,
    select: (state) => signedInAccountId(state.account),
  });

  const queryKey = [PUSH_STANDING_QUERY, accountId, key?.token];
  const mutationKey = [PUSH_STANDING_QUERY, accountId];
  // Note that the section draws at once from the standing kept at the last read, which the read still asks again over.
  const kept = keptStanding(accountId, key?.token);

  const { data: read } = useQuery({
    queryKey,
    enabled: key !== undefined,
    retry: false,
    initialData: kept,
    initialDataUpdatedAt: 0,
    queryFn: () =>
      key === undefined
        ? null
        : registeredPushDevice(acts, key)
            .then(() => acts[ACT_KIND.PUSH_DEVICE_STATUS](key))
            .then((answer) => {
              // Note that a read the service refused leaves the standing drawn as it stands, rather than taking the section away.
              if ("failure" in answer) {
                return queries.getQueryData<PushDeviceStatusAnswer | null>(queryKey) ?? null;
              }

              return answer;
            }),
  });

  // Note that the standing is kept from what the query holds, never from a read's own answer, since a read a choice canceled still answers but never lands, so an older standing never overwrites a newer choice's.
  const token = key?.token;

  useEffect(() => {
    if (accountId !== undefined && token !== undefined && read != null) {
      keepStanding(accountId, token, read);
    }
  }, [accountId, token, read]);

  const { mutate } = useMutation({
    mutationKey,
    scope: { id: PUSH_STANDING_QUERY },
    mutationFn: (notify: PushNotify) =>
      key === undefined
        ? Promise.resolve(false)
        : write(() => acts[ACT_KIND.PUSH_DEVICE_NOTIFY]({ ...key, notify }), {
            refused: (answer) => ("failure" in answer ? PUSH_NOTIFY_REFUSED : undefined),
          }),
    onMutate: () => queries.cancelQueries({ queryKey }),
    onSuccess: async (went, notify) => {
      if (!went) return;
      await queries.cancelQueries({ queryKey });
      queries.setQueryData<PushDeviceStatusAnswer | null>(
        queryKey,
        (held) => held && { ...held, notify },
      );
    },
  });

  const picked = useMutationState({
    filters: { mutationKey, status: "pending" },
    select: (mutation) => mutation.state.variables,
  }).findLast(isPushNotify);

  const standing =
    read == null ? undefined : picked === undefined ? read : { ...read, notify: picked };

  return {
    standing: key === undefined ? undefined : standing,
    choose: (notify) => {
      if (standing !== undefined) mutate(notify);
    },
  };
}

export function isPushNotify(id: unknown): id is PushNotify {
  return Object.values(PUSH_NOTIFY).some((notify) => notify === id);
}
