import { switchWatch } from "@repo/features/switch-watch";

function onHidden(left: () => void): () => void {
  const moved = () => {
    if (document.visibilityState === "hidden") left();
  };

  document.addEventListener("visibilitychange", moved);

  return () => document.removeEventListener("visibilitychange", moved);
}

export const switches = switchWatch(onHidden);
