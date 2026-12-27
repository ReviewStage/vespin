import type { Session, WebContents } from "electron";
import { expect, test } from "vitest";
import { grantWindowPermissions } from "./window-permissions";

type CheckHandler = Parameters<Session["setPermissionCheckHandler"]>[0];

type RequestHandler = Parameters<Session["setPermissionRequestHandler"]>[0];

// SAFETY: the pages are only identities the handlers compare, which nothing here reads further.
const own = {} as WebContents;

// SAFETY: the pages are only identities the handlers compare, which nothing here reads further.
const foreign = {} as WebContents;

function grantedSession(live = true) {
  let check: CheckHandler = null;
  let request: RequestHandler = null;
  grantWindowPermissions(
    {
      setPermissionCheckHandler: (handler) => {
        check = handler;
      },
      setPermissionRequestHandler: (handler) => {
        request = handler;
      },
    },
    (webContents) => webContents === own,
    {
      live: () => live,
      ask: (_page, grant) => grant(true),
    },
  );

  const asked = (
    webContents: WebContents,
    permission: Parameters<NonNullable<RequestHandler>>[1],
    details: Partial<Electron.MediaAccessPermissionRequest> = {},
  ): boolean => {
    let granted: boolean | undefined;
    // SAFETY: the handlers read only the frame and media types of a request's details.
    request?.(webContents, permission, (answer) => (granted = answer), {
      requestingUrl: "app://desktop/panel",
      isMainFrame: true,
      ...details,
    } as Electron.MediaAccessPermissionRequest);
    expect(granted, "every request is answered").not.toBeUndefined();

    return granted === true;
  };

  const checked = (
    webContents: WebContents | null,
    permission: Parameters<NonNullable<CheckHandler>>[1],
    mediaType?: "audio" | "video",
    isMainFrame = true,
  ): boolean =>
    // SAFETY: the handlers read only whether the frame is the main one and its media type.
    check?.(webContents, permission, "app://desktop/panel", {
      isMainFrame,
      ...(mediaType === undefined ? undefined : { mediaType }),
    } as Electron.PermissionCheckHandlerHandlerDetails) === true;

  return { asked, checked };
}

test("a window of Vespin's own takes the microphone, never the camera", () => {
  const { asked, checked } = grantedSession();
  expect(asked(own, "media", { mediaTypes: ["audio"] })).toBe(true);
  expect(asked(own, "media", { mediaTypes: ["audio", "video"] })).toBe(false);
  expect(asked(own, "media", { mediaTypes: ["video"] })).toBe(false);
  expect(checked(own, "media", "audio")).toBe(true);
  expect(checked(own, "media", "video")).toBe(false);
});

test("a window of Vespin's own is refused every other permission", () => {
  const { asked, checked } = grantedSession();
  expect(asked(own, "notifications")).toBe(false);
  expect(asked(own, "pointerLock")).toBe(false);
  expect(checked(own, "geolocation")).toBe(false);
});

test("a page that is no window of Vespin's is refused full screen and the microphone alike", () => {
  const { asked, checked } = grantedSession();
  expect(asked(foreign, "fullscreen")).toBe(false);
  expect(asked(foreign, "media", { mediaTypes: ["audio"] })).toBe(false);
  expect(checked(foreign, "fullscreen")).toBe(false);
  expect(checked(null, "media", "audio")).toBe(false);
});

test("the panel's main frame shares a screen only while a call is live", () => {
  expect(grantedSession(false).asked(own, "media", { mediaTypes: [] })).toBe(false);
  expect(grantedSession(false).checked(own, "media")).toBe(false);

  const calling = grantedSession();
  expect(calling.asked(own, "media", { mediaTypes: [], isMainFrame: false })).toBe(false);
  expect(calling.checked(own, "media", undefined, false)).toBe(false);
  expect(calling.asked(own, "media", { mediaTypes: [] })).toBe(true);
  expect(calling.checked(own, "media")).toBe(true);
});
