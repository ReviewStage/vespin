import { desktopHandoffOf, type HandoffReads } from "@repo/features/ios-system-activity";
import type { ReadLink } from "@repo/features/link-grammar";
import { useEffect } from "react";
import { appPlatform } from "./app-platform.js";

function handedOff(shown: readonly ReadLink[], reads: HandoffReads): string | undefined {
  for (const link of shown) {
    const activity = desktopHandoffOf(link, reads);

    if (activity !== undefined) return activity.webpageUrl;
  }

  return undefined;
}

export function useHandoff(shown: () => readonly ReadLink[], reads: HandoffReads): void {
  const webpageUrl = appPlatform().handoff === undefined ? undefined : handedOff(shown(), reads);

  useEffect(() => {
    const tell = appPlatform().handoff;

    if (tell === undefined) return;

    if (webpageUrl === undefined) {
      tell(null);

      return;
    }

    tell({ webpageUrl });
  }, [webpageUrl]);
}
