import {
  type DrawnPlaceholder,
  placeholderShown,
  type SurfaceKind,
} from "@repo/features/surface-open";
import { createContext, type ReactNode, useContext, useLayoutEffect } from "react";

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
  useLayoutEffect(() => {
    if (!drawn) return;

    return placeholderShown(surfaces, placeholder);
  }, [drawn, placeholder, surfaces]);
}
