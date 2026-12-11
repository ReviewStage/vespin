import type { WebContents, WebFrameMain } from "electron";

interface SenderEvent {
  sender: Pick<WebContents, "isDestroyed" | "getURL">;
  senderFrame?: Pick<WebFrameMain, "url"> | null;
}

export function trustedSenderOf(trustedUrls: readonly string[]): (event: SenderEvent) => boolean {
  return (event) => {
    if (event.sender.isDestroyed()) return false;

    const url = event.senderFrame?.url ?? event.sender.getURL();

    return trustedUrls.includes(url.split("?")[0] ?? url);
  };
}
