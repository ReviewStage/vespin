import { placeholderShown, type SurfaceKind } from "@repo/features/surface-open";
import { PlaceholderScope as KitPlaceholderScope, type PlaceholderShown } from "@repo/ui";
import { type ReactNode, useCallback } from "react";

export function PlaceholderScope({
  surfaces,
  children,
}: {
  surfaces: readonly SurfaceKind[];
  children: ReactNode;
}): React.JSX.Element {
  const onShown = useCallback<PlaceholderShown>(
    (placeholder) => placeholderShown(surfaces, placeholder),
    [surfaces],
  );

  return <KitPlaceholderScope onShown={onShown}>{children}</KitPlaceholderScope>;
}
