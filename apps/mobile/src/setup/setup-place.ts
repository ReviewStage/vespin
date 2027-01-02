import { Predicate } from "effect";
import { Settings } from "react-native";
import { createSetupPlaceStore, type SetupPlaceRead } from "./setup-place-store.js";

export const SETUP_STEP_ROUTE = "/setup/[step]";

export const SETUP_PROVIDER_ROUTE = "/setup/provider";

const SETUP_PLACE_KEY = "setupPlace";

const store = createSetupPlaceStore({
  read: () => {
    const kept: unknown = Settings.get(SETUP_PLACE_KEY);

    return Predicate.isString(kept) ? kept : null;
  },
  write: (value) => Settings.set({ [SETUP_PLACE_KEY]: value }),
});

export type { SetupPlaceRead };

export const useStoredSetupPlace = store.useStoredPlace;

export const forgetStoredSetupPlace = store.forget;

export const useSetupPlace = store.useSetupPlace;
