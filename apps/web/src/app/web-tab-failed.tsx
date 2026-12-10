import { RELOAD_ROOM, ReloadState } from "@repo/ui/error-boundary";
import { createRoot } from "react-dom/client";

export const TAB_FAILED = "This page could not be shown.";

export function reloadTab(): void {
  location.reload();
}

export function drawTabFailed(rootElement: HTMLElement): void {
  rootElement.replaceChildren();
  createRoot(rootElement).render(
    <ReloadState failure={TAB_FAILED} room={RELOAD_ROOM.WINDOW} onReload={reloadTab} />,
  );
}
