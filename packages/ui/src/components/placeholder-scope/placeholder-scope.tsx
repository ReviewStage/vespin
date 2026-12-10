import {
  type DrawnPlaceholder,
  placeholderShown,
  type SurfaceKind,
} from "@repo/features/surface-open";
import {
  createContext,
  type ReactNode,
  useContext,
  useLayoutEffect,
  useSyncExternalStore,
} from "react";
import { useKeptOnScreen } from "../kept-pane/kept-pane.js";

const NO_SURFACES: readonly SurfaceKind[] = [];

const PlaceholderSurfacesContext = createContext<readonly SurfaceKind[]>(NO_SURFACES);

export function PlaceholderScope({
  surfaces,
  children,
}: {
  surfaces: readonly SurfaceKind[];
  children: ReactNode;
}): React.JSX.Element {
  return (
    <PlaceholderSurfacesContext.Provider value={surfaces}>
      {children}
    </PlaceholderSurfacesContext.Provider>
  );
}

export function usePlaceholderDrawn(placeholder: DrawnPlaceholder, drawn: boolean): void {
  const surfaces = useContext(PlaceholderSurfacesContext);
  const onScreen = useKeptOnScreen();
  const seen = useSyncExternalStore(onScreen.listen, onScreen.now, onScreen.now);
  const shown = drawn && seen;
  useLayoutEffect(() => {
    if (!shown) return;

    return placeholderShown(surfaces, placeholder);
  }, [shown, placeholder, surfaces]);
}
