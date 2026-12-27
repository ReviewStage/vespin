import {
  createContext,
  type ReactNode,
  useContext,
  useLayoutEffect,
  useSyncExternalStore,
} from "react";
import { useKeptOnScreen } from "../kept-pane/kept-pane.js";

export const PLACEHOLDER = {
  SKELETON: "skeleton",
  SPINNER: "spinner",
} as const;

export type Placeholder = (typeof PLACEHOLDER)[keyof typeof PLACEHOLDER];

export type PlaceholderShown = (placeholder: Placeholder) => () => void;

const PlaceholderShownContext = createContext<PlaceholderShown | undefined>(undefined);

export function PlaceholderScope({
  onShown,
  children,
}: {
  onShown: PlaceholderShown;
  children: ReactNode;
}): React.JSX.Element {
  return <PlaceholderShownContext value={onShown}>{children}</PlaceholderShownContext>;
}

export function usePlaceholderDrawn(placeholder: Placeholder, drawn: boolean): void {
  const onShown = useContext(PlaceholderShownContext);
  const onScreen = useKeptOnScreen();
  const seen = useSyncExternalStore(onScreen.listen, onScreen.now, onScreen.now);
  const shown = drawn && seen;
  useLayoutEffect(() => {
    if (!shown) return;

    return onShown?.(placeholder);
  }, [shown, placeholder, onShown]);
}
