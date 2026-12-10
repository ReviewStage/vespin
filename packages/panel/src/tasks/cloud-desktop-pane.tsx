import { BROWSER_LIVE, BROWSER_LIVE_CLOSE_REASON } from "@repo/features/browser-live-wire";
import {
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  FILL_ELEMENT,
  Fill,
  IconButton,
  PaneBar,
  RemoteSurface,
  SPINNER_SIZE,
  Spinner,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  Tooltip,
} from "@repo/ui";
import { HandIcon, MousePointerClickIcon } from "@repo/ui/icons";
import { useRef } from "react";
import { useTabActions } from "../desktop/strip-tabs.js";
import { usePhoneRoom } from "../stage-room.js";
import { usePageVisible } from "../use-page-visible.js";
import { desktopOf } from "./browser-name.js";
import { CLOUD_BROWSER_PHASE, type CloudBrowserView } from "./cloud-browser-live.js";
import { CLOUD_LIVE_CLASS, remoteInputOf, useCloudLiveSurface } from "./cloud-live-surface.js";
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

function standingOf(
  view: CloudBrowserView,
  memberName: (userId: string) => string | undefined,
): string {
  const driver = view.driver?.driver ?? null;

  if (view.driver?.yours === true) return "You're driving";

  if (driver !== null) return `${memberName(driver.userId) ?? "A teammate"} is driving`;

  return view.phase === CLOUD_BROWSER_PHASE.LIVE ? "Take over to use the desktop" : "";
}

export function CloudDesktopPane({
  agentId,
  agentName,
  shown,
  memberName,
}: {
  agentId: string;
  agentName: string;
  shown: boolean;
  memberName: (userId: string) => string | undefined;
}): React.JSX.Element {
  const canvas = useRef<HTMLCanvasElement>(null);
  const visible = usePageVisible();
  const sandboxWaited = useSandboxOpen(agentId) === false;
  const watched = shown && visible && !sandboxWaited;

  const { body, size, live, view, watchAgain } = useCloudLiveSurface({
    canvas,
    target: { agentId, tabId: BROWSER_LIVE.DESKTOP_TAB },
    watched,
  });

  const remote = remoteInputOf(live);
  const yours = view.driver?.yours === true;
  const isLive = view.phase === CLOUD_BROWSER_PHASE.LIVE;
  const notice = noticeOf(view);
  const phone = usePhoneRoom();

  const resumable =
    view.phase === CLOUD_BROWSER_PHASE.ENDED && view.ended === BROWSER_LIVE_CLOSE_REASON.IDLE;

  const steer = yours
    ? { label: "Hand back", icon: <HandIcon aria-hidden="true" />, onPress: live.handBack }
    : {
        label: "Take over",
        icon: <MousePointerClickIcon aria-hidden="true" />,
        onPress: live.takeOver,
      };

  const steerOff = !yours && !isLive;

  useTabActions(
    phone
      ? [
          [
            {
              label: steer.label,
              icon: steer.icon,
              disabled: steerOff,
              onSelect: steer.onPress,
            },
          ],
        ]
      : undefined,
  );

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
        actions={
          phone ? null : (
            <Tooltip label={steer.label}>
              <IconButton
                icon={steer.icon}
                label={steer.label}
                disabled={steerOff}
                onClick={steer.onPress}
              />
            </Tooltip>
          )
        }
      />
      <div className={CLOUD_LIVE_CLASS.STANDING}>
        <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED} truncate>
          {standingOf(view, memberName)}
        </Text>
      </div>
      <Fill clip ref={body} className={CLOUD_LIVE_CLASS.BODY}>
        <div className="relative flex-none" style={{ width: size.width, height: size.height }}>
          <RemoteSurface
            ref={canvas}
            label="The desktop"
            width={size.width}
            height={size.height}
            driving={yours}
            onPointer={remote.pointer}
            onWheel={remote.wheel}
            onKey={remote.key}
            onPaste={remote.paste}
          />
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
