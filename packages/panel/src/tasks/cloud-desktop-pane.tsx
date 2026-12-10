import { BROWSER_LIVE, BROWSER_LIVE_CLOSE_REASON } from "@repo/features/browser-live-wire";
import {
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  FILL_ELEMENT,
  Fill,
  PaneBar,
  RemoteView,
  SPINNER_SIZE,
  Spinner,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
} from "@repo/ui";
import { useRef } from "react";
import { usePageVisible } from "../use-page-visible.js";
import { desktopOf } from "./browser-name.js";
import { CLOUD_BROWSER_PHASE, type CloudBrowserView } from "./cloud-browser-live.js";
import { CLOUD_LIVE_CLASS, useCloudLiveSurface } from "./cloud-live-surface.js";
import { useSandboxOpen } from "./use-workspace-agents.js";

export const DESKTOP_WORDS = { TITLE: "Desktop" } as const;

type Notice =
  | { readonly waiting: true; readonly label: string }
  | { readonly waiting: false; readonly words: string };

function noticeOf(view: CloudBrowserView): Notice | undefined {
  if (view.phase === CLOUD_BROWSER_PHASE.ENDED) {
    const words =
      view.ended === BROWSER_LIVE_CLOSE_REASON.GONE
        ? "This desktop has closed"
        : "Paused while no one watched";

    return { waiting: false, words };
  }

  if (view.phase === CLOUD_BROWSER_PHASE.RECONNECTING) {
    return { waiting: true, label: "Reconnecting" };
  }

  return view.painted ? undefined : { waiting: true, label: "Starting the desktop" };
}

export function CloudDesktopPane({
  agentId,
  agentName,
  shown,
}: {
  agentId: string;
  agentName: string;
  shown: boolean;
}): React.JSX.Element {
  const canvas = useRef<HTMLCanvasElement>(null);
  const visible = usePageVisible();
  const sandboxWaited = useSandboxOpen(agentId) === false;
  const watched = shown && visible && !sandboxWaited;

  const { body, size, view, watchAgain } = useCloudLiveSurface({
    canvas,
    target: { agentId, tabId: BROWSER_LIVE.DESKTOP_TAB },
    watched,
  });

  const notice = noticeOf(view);

  const resumable =
    view.phase === CLOUD_BROWSER_PHASE.ENDED && view.ended === BROWSER_LIVE_CLOSE_REASON.IDLE;

  return (
    <Fill
      as={FILL_ELEMENT.SECTION}
      className="browser-view cloud-browser-view file-view"
      aria-label={DESKTOP_WORDS.TITLE}
    >
      <PaneBar
        middle={
          <Text variant={TEXT_VARIANT.BODY} truncate>
            {desktopOf(agentName)}
          </Text>
        }
      />
      <Fill clip ref={body} className={CLOUD_LIVE_CLASS.BODY}>
        <div className="relative flex-none" style={{ width: size.width, height: size.height }}>
          <RemoteView ref={canvas} label="The desktop" width={size.width} height={size.height} />
        </div>
        {notice === undefined ? null : notice.waiting ? (
          <div className={CLOUD_LIVE_CLASS.NOTICE}>
            <Spinner delay label={notice.label} size={SPINNER_SIZE.REGION} />
          </div>
        ) : (
          <div className={CLOUD_LIVE_CLASS.NOTICE}>
            <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
              {notice.words}
            </Text>
            {resumable ? (
              <Button
                size={BUTTON_SIZE.COMPACT}
                variant={BUTTON_VARIANT.OUTLINE}
                onClick={watchAgain}
              >
                Watch again
              </Button>
            ) : null}
          </div>
        )}
      </Fill>
    </Fill>
  );
}
