import {
  type DrawnPlaceholder,
  markPlaceholderDrawn,
  type SurfaceKind,
  surfacePlaceholderMarks,
} from "@repo/features/surface-open";
import {
  createContext,
  type ReactNode,
  useContext,
  useLayoutEffect,
  useRef,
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
  const standing = useRef(surfaces);
  useLayoutEffect(() => {
    standing.current = surfaces;
  }, [surfaces]);
  useLayoutEffect(() => {
    if (!shown) return;

    for (const surface of standing.current) {
      markPlaceholderDrawn(surfacePlaceholderMarks(surface), placeholder);
    }
  }, [shown, placeholder]);
}
