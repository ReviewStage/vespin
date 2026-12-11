import { BROWSER_LIVE, BROWSER_LIVE_CLOSE_REASON } from "@repo/features/browser-live-wire";
import {
  ANNOUNCE,
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  type ButtonVariant,
  FILL_ELEMENT,
  Fill,
  forkEffect,
  PaneBar,
  RemoteNotice,
  type RemotePoint,
  RemoteSurface,
  SPINNER_SIZE,
  Spinner,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  Tooltip,
  useAnnounce,
} from "@repo/ui";
import { HandIcon, MousePointerClickIcon } from "@repo/ui/icons";
import { Duration, Effect } from "effect";
import { useEffect, useRef, useState } from "react";
import { useTabActions } from "../desktop/strip-tabs.js";
import { usePhoneRoom } from "../stage-room.js";
import { useAnnounceShown } from "../use-announce-shown.js";
import { usePageVisible } from "../use-page-visible.js";
import { desktopOf } from "./browser-name.js";
import { CLOUD_BROWSER_PHASE, type CloudBrowserView } from "./cloud-browser-live.js";
import { CLOUD_LIVE_CLASS, remoteInputOf, useCloudLiveSurface } from "./cloud-live-surface.js";
import { useSandboxOpen } from "./use-workspace-agents.js";

export const DESKTOP_WORDS = { TITLE: "Desktop" } as const;

const VIEW_ONLY = "View only";

const TAKE_CONTROL_HINT = "Take control to click and type.";

const NUDGE_SHOWN = Duration.seconds(4);

interface Steer {
  readonly label: string;
  readonly icon: React.JSX.Element;
  readonly variant: ButtonVariant;
  readonly hint: string;
  readonly disabled: boolean;
  readonly onPress: () => void;
}

function SteerPress({ steer }: { steer: Steer }): React.JSX.Element {
  return (
    <Tooltip label={steer.hint}>
      <Button
        size={BUTTON_SIZE.COMPACT}
        variant={steer.variant}
        icon={steer.icon}
        disabled={steer.disabled}
        focusableWhenDisabled
        onClick={steer.onPress}
      >
        {steer.label}
      </Button>
    </Tooltip>
  );
}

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

interface Standing {
  readonly label: string | undefined;
  readonly said: string;
  readonly hint: string;
  readonly nudge: string;
}

function standingOf(input: {
  view: CloudBrowserView;
  agentName: string;
  memberName: (userId: string) => string | undefined;
}): Standing {
  const { view, agentName, memberName } = input;
  const driver = view.driver?.driver ?? null;

  if (view.driver?.yours === true) {
    return {
      label: undefined,
      said: "You're driving",
      hint: `Hand the desktop back to ${agentName}`,
      nudge: "",
    };
  }

  if (driver !== null) {
    const name = memberName(driver.userId) ?? "A teammate";

    return {
      label: `${name} is driving`,
      said: `${name} is driving`,
      hint: TAKE_CONTROL_HINT,
      nudge: `${name} is driving this desktop. Wait until they hand it back.`,
    };
  }

  return {
    label: VIEW_ONLY,
    said: "",
    hint: TAKE_CONTROL_HINT,
    nudge: `${VIEW_ONLY}. ${TAKE_CONTROL_HINT}`,
  };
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
  const [nudge, setNudge] = useState<RemotePoint | undefined>(undefined);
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
  const standing = standingOf({ view, agentName, memberName });
  const driver = view.driver?.driver ?? null;
  const driven = driver !== null;
  const phone = usePhoneRoom();

  useEffect(() => {
    if (nudge === undefined) return;

    return forkEffect(
      Effect.sleep(NUDGE_SHOWN).pipe(Effect.andThen(Effect.sync(() => setNudge(undefined)))),
    );
  }, [nudge]);

  const resumable =
    view.phase === CLOUD_BROWSER_PHASE.ENDED && view.ended === BROWSER_LIVE_CLOSE_REASON.IDLE;

  const refusal = view.takeoverRefused
    ? "Only whoever started this agent can drive its desktop."
    : undefined;

  useAnnounce(ANNOUNCE.POLITE, refusal === undefined ? standing.said : "");
  useAnnounceShown(ANNOUNCE.ALERT, refusal ?? "");
  useAnnounceShown(ANNOUNCE.POLITE, notice?.waiting === false ? notice.words : "");
  useAnnounceShown(ANNOUNCE.POLITE, nudge === undefined ? "" : standing.nudge);

  const takeControl: Steer = {
    label: "Take control",
    icon: <MousePointerClickIcon aria-hidden="true" />,
    variant: BUTTON_VARIANT.ATTENTION,
    hint: standing.hint,
    disabled: !isLive,
    onPress: () => {
      setNudge(undefined);
      live.takeOver();
    },
  };

  const steer: Steer = yours
    ? {
        label: "Hand back",
        icon: <HandIcon aria-hidden="true" />,
        variant: BUTTON_VARIANT.OUTLINE,
        hint: standing.hint,
        disabled: false,
        onPress: live.handBack,
      }
    : takeControl;

  useTabActions(
    phone
      ? [
          [
            {
              label: steer.label,
              icon: steer.icon,
              disabled: steer.disabled,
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
            <>
              {standing.label === undefined ? null : (
                <span className="cloud-browser-view-only">
                  <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED} truncate>
                    {standing.label}
                  </Text>
                </span>
              )}
              <SteerPress steer={steer} />
            </>
          )
        }
      />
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
            onRefused={isLive ? setNudge : undefined}
          />
          {refusal !== undefined ? (
            <RemoteNotice>{refusal}</RemoteNotice>
          ) : nudge === undefined || yours ? null : (
            <RemoteNotice
              at={nudge}
              action={driven ? undefined : <SteerPress steer={takeControl} />}
            >
              {standing.nudge}
            </RemoteNotice>
          )}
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
