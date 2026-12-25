import { signedInAccountId } from "@repo/credentials/snapshot";
import { selectAccount, selectAppSettingsView, selectWorkspaces } from "@repo/host/app-state-reads";
import {
  type SetupPlace,
  type SetupStep,
  setupAtOf,
  setupPlaceFrom,
  setupPlaceOf,
  setupPlacesJson,
  setupSteps,
} from "@repo/settings";
import { useQuery } from "@tanstack/react-query";
import { Option, Schema } from "effect";
import { useSyncExternalStore } from "react";
import { appStateQuery } from "../host/app-state-query.js";

export interface SetupPlaceStorage {
  readonly read: () => string | null;
  readonly write: (value: string | null) => void;
}

export interface SetupPlaceRead {
  readonly place: SetupPlace;
  readonly steps: readonly SetupStep[];
  readonly at: number;
  readonly latestSteps: () => readonly SetupStep[];
  readonly move: (change: Partial<SetupPlace>) => void;
  readonly keepAt: (at: number) => void;
  readonly clear: () => void;
}

type StoredPlaces = typeof setupPlacesJson.Type;

const decodePlaces = Schema.decodeUnknownOption(setupPlacesJson);
const encodePlaces = Schema.encodeSync(setupPlacesJson);

export interface SetupPlaceStore {
  readonly read: () => StoredPlaces;
  readonly get: (accountId: string | undefined) => SetupPlace | undefined;
  readonly set: (accountId: string, place: SetupPlace) => void;
  readonly forget: (accountId: string) => void;
  readonly subscribe: (listener: () => void) => () => void;
  readonly useStoredPlace: (accountId: string | undefined) => SetupPlace | undefined;
  readonly useSetupPlace: () => SetupPlaceRead;
}

export function createSetupPlaceStore(storage: SetupPlaceStorage): SetupPlaceStore {
  const listeners = new Set<() => void>();
  let current: StoredPlaces = Option.getOrElse(decodePlaces(storage.read()), () => ({}));

  const notify = () => {
    for (const listener of listeners) listener();
  };

  const persist = (next: StoredPlaces) => {
    current = next;
    storage.write(Object.keys(next).length === 0 ? null : encodePlaces(next));
    notify();
  };

  const read = () => current;

  const get = (accountId: string | undefined) =>
    accountId === undefined ? undefined : current[accountId];

  const set = (accountId: string, place: SetupPlace) => {
    persist({ ...current, [accountId]: place });
  };

  const forget = (accountId: string) => {
    if (!(accountId in current)) return;
    const { [accountId]: _done, ...rest } = current;
    persist(rest);
  };

  const subscribe = (listener: () => void) => {
    listeners.add(listener);

    return () => {
      listeners.delete(listener);
    };
  };

  function useStoredPlace(accountId: string | undefined): SetupPlace | undefined {
    const places = useSyncExternalStore(subscribe, read);

    return accountId === undefined ? undefined : places[accountId];
  }

  function useSetupPlace(): SetupPlaceRead {
    const account = useQuery({ ...appStateQuery, select: selectAccount }).data;
    const accountId = signedInAccountId(account);
    const local = useStoredPlace(accountId);
    const stored = useQuery({ ...appStateQuery, select: selectAppSettingsView }).data?.setupPlace;
    const { data: workspaces = [] } = useQuery({ ...appStateQuery, select: selectWorkspaces });

    const place = setupPlaceOf(local ?? setupPlaceFrom(stored), workspaces);

    const latest = () => setupPlaceOf(get(accountId) ?? setupPlaceFrom(stored), workspaces);

    const move = (change: Partial<SetupPlace>) => {
      if (accountId === undefined) return;
      set(accountId, { ...latest(), ...change });
    };

    const steps = setupSteps(place.audience);

    return {
      place,
      steps,
      at: setupAtOf(place),
      latestSteps: () => setupSteps(latest().audience),
      move,
      keepAt: (at) => {
        if (latest().at !== at) move({ at });
      },
      clear: () => {
        if (accountId !== undefined) forget(accountId);
      },
    };
  }

  return { read, get, set, forget, subscribe, useStoredPlace, useSetupPlace };
}
