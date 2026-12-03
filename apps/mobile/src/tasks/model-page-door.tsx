// model-page-door.tsx -- the door between New agent and its Model page pushed over it in its own stack on an iPhone: New agent lends its model choices as they stand, and the page draws them and makes its picks through them.
//
// Note that the choices go through this door rather than expo-router's params, as the automation editor's prompt does (`prompt-pick.tsx`), because a pick changes them while the page stands, and a pushed route's params are read once as it opens.

import type { ModelChoices } from "@repo/ui-native";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
} from "react";

/** Where New agent's Model page stands, inside New agent's own stack. */
export const MODEL_PAGE_ROUTE = "/start-agent/model";

/** What New agent's stack shares: the choices New agent lends as they stand, and who hears them change. */
interface ModelPageDoor {
  readonly lend: (choices: ModelChoices | undefined) => void;
  readonly lent: () => ModelChoices | undefined;
  readonly subscribe: (listener: () => void) => () => void;
}

const ModelPageContext = createContext<ModelPageDoor | undefined>(undefined);

/** A door lending nothing yet. */
function modelPageDoor(): ModelPageDoor {
  let lending: ModelChoices | undefined;
  const listeners = new Set<() => void>();

  return {
    lend: (choices) => {
      lending = choices;

      for (const listener of listeners) listener();
    },
    lent: () => lending,
    subscribe: (listener) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** Nothing lent, for a page drawn with no door around it. */
function nothingLent(): undefined {
  return undefined;
}

/** Nothing to hear, for a page drawn with no door around it. */
function hearNothing(): () => void {
  return () => {};
}

/** Holds the door for New agent's pages, around its stack, made once so nothing under it draws again. */
export function ModelPageProvider({ children }: { readonly children: ReactNode }) {
  const [door] = useState(modelPageDoor);

  return <ModelPageContext value={door}>{children}</ModelPageContext>;
}

/** Lends the Model page the caller's choices as each draw makes them, and takes them back as the caller goes. */
export function useLendModelChoices(choices: ModelChoices): void {
  const door = useContext(ModelPageContext);

  useEffect(() => {
    door?.lend(choices);
  });

  useEffect(() => () => door?.lend(undefined), [door]);
}

/** The choices New agent lends the Model page as they stand; none where nothing lends them. */
export function useLentModelChoices(): ModelChoices | undefined {
  const door = useContext(ModelPageContext);

  return useSyncExternalStore(door?.subscribe ?? hearNothing, door?.lent ?? nothingLent);
}
