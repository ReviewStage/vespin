import {
  type DrawnPlaceholder,
  placeholderShown,
  type SurfaceKind,
} from "@repo/features/surface-open";
import { createContext, type ReactNode, useContext, useLayoutEffect, useRef } from "react";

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
  const standing = useRef(surfaces);
  useLayoutEffect(() => {
    standing.current = surfaces;
  }, [surfaces]);
  useLayoutEffect(() => {
    if (!drawn) return;

    return placeholderShown(standing.current, placeholder);
  }, [drawn, placeholder]);
}
