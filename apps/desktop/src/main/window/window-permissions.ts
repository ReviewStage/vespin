import type { Session, WebContents } from "electron";

const GRANTED = {
  MEDIA: "media",
  FULLSCREEN: "fullscreen",
  DISPLAY_CAPTURE: "display-capture",
} as const;

const AUDIO = "audio";

export interface DisplayCaptureDoor {
  readonly live: (page: WebContents) => boolean;
  readonly ask: (page: WebContents, grant: (granted: boolean) => void) => void;
}

export function grantWindowPermissions(
  session: Pick<Session, "setPermissionCheckHandler" | "setPermissionRequestHandler">,
  ownWindow: (webContents: WebContents) => boolean,
  display: DisplayCaptureDoor,
): void {
  session.setPermissionCheckHandler((webContents, permission, _origin, details) => {
    if (webContents === null || !ownWindow(webContents)) return false;

    if (permission === GRANTED.FULLSCREEN) return true;

    if (permission !== GRANTED.MEDIA) return false;

    if (details.mediaType === undefined) return details.isMainFrame && display.live(webContents);

    return details.mediaType === AUDIO;
  });
  session.setPermissionRequestHandler((webContents, permission, callback, details) => {
    if (!ownWindow(webContents)) {
      callback(false);

      return;
    }

    if (permission === GRANTED.FULLSCREEN) {
      callback(true);

      return;
    }

    const mediaTypes = "mediaTypes" in details ? (details.mediaTypes ?? []) : [];
    const asksDisplay = permission === GRANTED.MEDIA && mediaTypes.length === 0;

    if (permission === GRANTED.DISPLAY_CAPTURE || asksDisplay) {
      if (!details.isMainFrame || !display.live(webContents)) {
        callback(false);

        return;
      }

      if (asksDisplay) display.ask(webContents, callback);
      else callback(true);

      return;
    }

    callback(
      permission === GRANTED.MEDIA && mediaTypes.every((mediaType: string) => mediaType === AUDIO),
    );
  });
}
