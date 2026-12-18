import { MODEL_PROVIDER } from "@repo/features/models-wire";
import {
  AVATAR_OUTLINE,
  AVATAR_SIZE,
  Avatar,
  BUTTON_CORNERS,
  type ButtonCorners,
  CALL_CARD_SURFACE,
  CALL_DEVICE,
  CALL_SHARE_STATE,
  CALL_SHARE_SURFACE,
  CallBar,
  CallCard,
  type CallCardSurface,
  type CallDevice,
  type CallLevels,
  CallMute,
  type CallShare,
  CallShareButton,
  CallShareNote,
  type CallShareState,
  CallShareStrip,
  type CallShareSurface,
  CallShareWindowLine,
  type CallStatus,
  callShareCaptioned,
  EndCallButton,
  GAP,
  HarnessMark,
  Inline,
  SHARE_SOURCE_KIND,
  SharePicker,
  type ShareSource,
  Stack,
  TalkButton,
  WorkingMark,
} from "@repo/ui";
import { useEffect, useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";
import { SHARE_SOURCES, SHARED_WINDOW_NAME, useStandInWindow } from "./share-fixtures";

const TASK_NAME = "Voice mode for agents";
const AGENT_NAME = "Redesign the call card";

function stay(): void {}

const CONNECTING: CallStatus = { stageWord: "Connecting…", agent: undefined };

const IDLE: CallStatus = { stageWord: undefined, agent: undefined };

const THINKING: CallStatus = { stageWord: undefined, agent: { action: undefined } };

const WORKING: CallStatus = {
  stageWord: undefined,
  agent: { action: "pnpm exec vitest run packages/ui/src/components/call" },
};

function useMutes(muted = false) {
  const [microphone, setMicrophone] = useState(muted);
  const [speaker, setSpeaker] = useState(muted);

  return {
    microphone: { muted: microphone, onPress: () => setMicrophone((was) => !was) },
    speaker: { muted: speaker, onPress: () => setSpeaker((was) => !was) },
  };
}

const STARTS_IN_MS = 1200;

interface Shared {
  readonly surface: CallShareSurface;
  readonly name: string | undefined;
}

const SHARED_WINDOW: Shared = { surface: CALL_SHARE_SURFACE.WINDOW, name: SHARED_WINDOW_NAME };

function sharedOf(source: ShareSource): Shared {
  return {
    surface:
      source.kind === SHARE_SOURCE_KIND.DISPLAY
        ? CALL_SHARE_SURFACE.SCREEN
        : CALL_SHARE_SURFACE.WINDOW,
    name: source.name,
  };
}

interface OwnedShare {
  readonly share: CallShare;
  readonly start: (next: Shared) => void;
}

function useShare(
  initial: CallShareState,
  {
    shared,
    pick,
    popOut = false,
  }: { shared?: Shared | undefined; pick?: (() => void) | undefined; popOut?: boolean } = {},
): OwnedShare {
  const [state, setState] = useState(initial);
  const [source, setSource] = useState(shared ?? SHARED_WINDOW);
  const [starting, setStarting] = useState(false);
  const preview = useStandInWindow();

  useEffect(() => {
    if (!starting) return undefined;

    const timer = window.setTimeout(() => {
      setStarting(false);
      setState(CALL_SHARE_STATE.SHARING);
    }, STARTS_IN_MS);

    return () => window.clearTimeout(timer);
  }, [starting]);

  const start = (next: Shared) => {
    setSource(next);
    setState(CALL_SHARE_STATE.STARTING);
    setStarting(true);
  };

  const stop = () => {
    setStarting(false);
    setState(CALL_SHARE_STATE.IDLE);
  };

  const onShare = pick ?? (() => start(source));

  switch (state) {
    case CALL_SHARE_STATE.IDLE:
      return { share: { state, onShare }, start };
    case CALL_SHARE_STATE.BLOCKED:
      return {
        share: { state, onShare, onOpenSettings: () => setState(CALL_SHARE_STATE.IDLE) },
        start,
      };
    case CALL_SHARE_STATE.STARTING:
      return {
        share: { state, source: { ...source, preview: undefined }, onStop: stop },
        start,
      };
    case CALL_SHARE_STATE.SHARING:
      return {
        share: {
          state,
          source: { ...source, preview },
          onStop: stop,
          onChange: pick,
          onPopOut: popOut ? stay : undefined,
        },
        start,
      };
  }
}

function OwnedShareButton({
  state,
  corners,
}: {
  state: CallShareState;
  corners: ButtonCorners;
}): React.JSX.Element {
  const { share } = useShare(state);

  return <CallShareButton share={share} corners={corners} />;
}

function OwnedBar({
  status,
  width,
  muted = false,
  share,
}: {
  status: CallStatus;
  width: number;
  muted?: boolean;
  share?: CallShareState;
}): React.JSX.Element {
  const mutes = useMutes(muted);

  return (
    <div style={{ width }}>
      {share === undefined ? (
        <CallBar status={status} {...mutes} onEnd={stay} />
      ) : (
        <SharedBar status={status} mutes={mutes} share={share} />
      )}
    </div>
  );
}

function SharedBar({
  status,
  mutes,
  share,
}: {
  status: CallStatus;
  mutes: ReturnType<typeof useMutes>;
  share: CallShareState;
}): React.JSX.Element {
  const shared = useShare(share);

  return <CallBar status={status} {...mutes} share={shared.share} onEnd={stay} />;
}

function AgentTile({ working }: { working: boolean }): React.JSX.Element {
  return (
    <Avatar
      name={AGENT_NAME}
      glyph={working ? <WorkingMark /> : <HarnessMark provider={MODEL_PROVIDER.ANTHROPIC} />}
      outline={AVATAR_OUTLINE.SQUARE}
      size={AVATAR_SIZE.INLINE}
      decorative
    />
  );
}

function OwnedCard({
  status,
  width,
  surface,
  muted = false,
  share,
}: {
  status: CallStatus;
  width: number;
  surface: CallCardSurface;
  muted?: boolean;
  share?: CallShare | undefined;
}): React.JSX.Element {
  const mutes = useMutes(muted);
  const working = status.stageWord === undefined && status.agent !== undefined;

  return (
    <div style={{ width }}>
      <CallCard
        agent={{ name: AGENT_NAME, tile: <AgentTile working={working} /> }}
        taskName={TASK_NAME}
        status={status}
        {...mutes}
        share={share}
        surface={surface}
        onReturn={stay}
        onEnd={stay}
      />
    </div>
  );
}

const WINDOW_CARD_WIDTH = 248;

function SharingCard({
  state,
  status = WORKING,
  surface = CALL_CARD_SURFACE.SIDEBAR,
  width = 280,
  shared,
  popOut = false,
}: {
  state: CallShareState;
  status?: CallStatus;
  surface?: CallCardSurface;
  width?: number;
  shared?: Shared | undefined;
  popOut?: boolean;
}): React.JSX.Element {
  const [picking, setPicking] = useState(false);
  const owned = useShare(state, { shared, popOut, pick: () => setPicking(true) });

  return (
    <>
      <OwnedCard status={status} width={width} surface={surface} share={owned.share} />
      <SharePicker
        open={picking}
        agentName={AGENT_NAME}
        sources={SHARE_SOURCES}
        onShare={(source) => {
          setPicking(false);
          owned.start(sharedOf(source));
        }}
        onCancel={() => setPicking(false)}
      />
    </>
  );
}

const COMPOSER_HEAD_WIDTH = 480;

function ComposerShareHead({ state }: { state: CallShareState }): React.JSX.Element {
  const { share } = useShare(state, { popOut: true, pick: stay });

  return (
    <div style={{ width: COMPOSER_HEAD_WIDTH }}>
      <CallShareNote share={share} />
      <CallShareStrip share={share} />
    </div>
  );
}

function WindowShareLine({ state }: { state: CallShareState }): React.JSX.Element | null {
  const { share } = useShare(state);
  const captioned = callShareCaptioned(share);

  return captioned === undefined ? null : (
    <div style={{ width: WINDOW_CARD_WIDTH }}>
      <CallShareWindowLine share={captioned} />
    </div>
  );
}

const SPEAKING: CallLevels = (draw) => {
  draw({ you: 0.5, voice: 1 });

  return () => undefined;
};

function OwnedMute({
  device,
  corners,
  on = false,
  levels,
}: {
  device: CallDevice;
  corners: ButtonCorners;
  on?: boolean;
  levels?: CallLevels;
}): React.JSX.Element {
  const [muted, setMuted] = useState(on);

  return (
    <CallMute
      device={device}
      muted={muted}
      corners={corners}
      levels={levels}
      onPress={() => setMuted((was) => !was)}
    />
  );
}

function CallControls(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="call-talk" title="Talk">
        <Inline gap={GAP.CONTROL}>
          <TalkButton onPress={stay} />
        </Inline>
      </CatalogSection>
      <CatalogSection id="call-controls" title="Mutes round and square, both muted, and End call">
        <Inline gap={GAP.CONTROL}>
          <OwnedMute device={CALL_DEVICE.SPEAKER} corners={BUTTON_CORNERS.ROUND} />
          <OwnedMute device={CALL_DEVICE.MICROPHONE} corners={BUTTON_CORNERS.ROUND} />
          <OwnedMute device={CALL_DEVICE.SPEAKER} corners={BUTTON_CORNERS.SQUARE} />
          <OwnedMute device={CALL_DEVICE.MICROPHONE} corners={BUTTON_CORNERS.SQUARE} />
          <OwnedMute device={CALL_DEVICE.SPEAKER} corners={BUTTON_CORNERS.ROUND} on />
          <OwnedMute device={CALL_DEVICE.MICROPHONE} corners={BUTTON_CORNERS.ROUND} on />
          <EndCallButton onPress={stay} />
        </Inline>
      </CatalogSection>
      <CatalogSection
        id="call-share"
        title="Share a window, starting, and stop sharing, round and square"
      >
        <Inline gap={GAP.CONTROL}>
          <OwnedShareButton state={CALL_SHARE_STATE.IDLE} corners={BUTTON_CORNERS.ROUND} />
          <OwnedShareButton state={CALL_SHARE_STATE.STARTING} corners={BUTTON_CORNERS.ROUND} />
          <OwnedShareButton state={CALL_SHARE_STATE.SHARING} corners={BUTTON_CORNERS.ROUND} />
          <OwnedShareButton state={CALL_SHARE_STATE.IDLE} corners={BUTTON_CORNERS.SQUARE} />
          <OwnedShareButton state={CALL_SHARE_STATE.SHARING} corners={BUTTON_CORNERS.SQUARE} />
        </Inline>
      </CatalogSection>
      <CatalogSection
        id="call-rings"
        title="Mutes ringed as each voice speaks: the voice loud, the caller at half, square, and a muted microphone, which rings for nobody"
      >
        <Inline gap={GAP.CONTROL}>
          <OwnedMute
            device={CALL_DEVICE.SPEAKER}
            corners={BUTTON_CORNERS.ROUND}
            levels={SPEAKING}
          />
          <OwnedMute
            device={CALL_DEVICE.MICROPHONE}
            corners={BUTTON_CORNERS.ROUND}
            levels={SPEAKING}
          />
          <OwnedMute
            device={CALL_DEVICE.SPEAKER}
            corners={BUTTON_CORNERS.SQUARE}
            levels={SPEAKING}
          />
          <OwnedMute
            device={CALL_DEVICE.MICROPHONE}
            corners={BUTTON_CORNERS.SQUARE}
            levels={SPEAKING}
          />
          <OwnedMute
            device={CALL_DEVICE.MICROPHONE}
            corners={BUTTON_CORNERS.ROUND}
            levels={SPEAKING}
            on
          />
        </Inline>
      </CatalogSection>
      <CatalogSection
        id="call-bar"
        title="The call bar connecting, idle, thinking, working, and muted, then at its narrowest, then with the share control idle, sharing, and sharing in the floating window's width"
      >
        <Stack gap={GAP.SECTION}>
          <OwnedBar status={CONNECTING} width={320} />
          <OwnedBar status={IDLE} width={320} />
          <OwnedBar status={THINKING} width={320} />
          <OwnedBar status={WORKING} width={320} />
          <OwnedBar status={IDLE} width={320} muted />
          <OwnedBar status={WORKING} width={200} />
          <OwnedBar status={WORKING} width={320} share={CALL_SHARE_STATE.IDLE} />
          <OwnedBar status={WORKING} width={320} share={CALL_SHARE_STATE.SHARING} />
          <OwnedBar status={WORKING} width={232} share={CALL_SHARE_STATE.SHARING} />
        </Stack>
      </CatalogSection>
      <CatalogSection
        id="call-card"
        title="The call card at the sidebar's foot working and muted, narrow, and in the floating window thinking and idle"
      >
        <Stack gap={GAP.SECTION}>
          <OwnedCard status={WORKING} width={280} surface={CALL_CARD_SURFACE.SIDEBAR} />
          <OwnedCard status={IDLE} width={280} surface={CALL_CARD_SURFACE.SIDEBAR} muted />
          <OwnedCard status={THINKING} width={220} surface={CALL_CARD_SURFACE.SIDEBAR} />
          <OwnedCard status={THINKING} width={320} surface={CALL_CARD_SURFACE.WINDOW} />
          <OwnedCard status={IDLE} width={320} surface={CALL_CARD_SURFACE.WINDOW} />
        </Stack>
      </CatalogSection>
      <CatalogSection
        id="call-card-share"
        title="The call card sharing: as it stands with no share, ready to share, Screen Recording off, starting, sharing a window with Change and Pop out, sharing a display, and narrow"
      >
        <Stack gap={GAP.SECTION}>
          <OwnedCard status={WORKING} width={280} surface={CALL_CARD_SURFACE.SIDEBAR} />
          <SharingCard state={CALL_SHARE_STATE.IDLE} />
          <SharingCard state={CALL_SHARE_STATE.BLOCKED} />
          <SharingCard state={CALL_SHARE_STATE.STARTING} />
          <SharingCard state={CALL_SHARE_STATE.SHARING} popOut />
          <SharingCard
            state={CALL_SHARE_STATE.SHARING}
            status={THINKING}
            shared={{ surface: CALL_SHARE_SURFACE.SCREEN, name: undefined }}
          />
          <SharingCard state={CALL_SHARE_STATE.SHARING} width={220} />
        </Stack>
      </CatalogSection>
      <CatalogSection
        id="call-share-head"
        title="The sharing strip and the Screen Recording note on their own, as the Talk view's composer draws them above the message: starting, sharing with Change and Pop out, and Screen Recording off; then the floating window's head line sharing and with Screen Recording off"
      >
        <Stack gap={GAP.SECTION}>
          <ComposerShareHead state={CALL_SHARE_STATE.STARTING} />
          <ComposerShareHead state={CALL_SHARE_STATE.SHARING} />
          <ComposerShareHead state={CALL_SHARE_STATE.BLOCKED} />
          <WindowShareLine state={CALL_SHARE_STATE.SHARING} />
          <WindowShareLine state={CALL_SHARE_STATE.BLOCKED} />
        </Stack>
      </CatalogSection>
      <CatalogSection
        id="call-window-share"
        title="The floating call window at its own width: as it stands with no share, ready to share, Screen Recording off, starting, sharing a window, and sharing while working"
      >
        <Stack gap={GAP.SECTION}>
          <OwnedCard status={IDLE} width={WINDOW_CARD_WIDTH} surface={CALL_CARD_SURFACE.WINDOW} />
          <SharingCard
            state={CALL_SHARE_STATE.IDLE}
            status={IDLE}
            surface={CALL_CARD_SURFACE.WINDOW}
            width={WINDOW_CARD_WIDTH}
          />
          <SharingCard
            state={CALL_SHARE_STATE.BLOCKED}
            status={IDLE}
            surface={CALL_CARD_SURFACE.WINDOW}
            width={WINDOW_CARD_WIDTH}
          />
          <SharingCard
            state={CALL_SHARE_STATE.STARTING}
            status={IDLE}
            surface={CALL_CARD_SURFACE.WINDOW}
            width={WINDOW_CARD_WIDTH}
          />
          <SharingCard
            state={CALL_SHARE_STATE.SHARING}
            status={IDLE}
            surface={CALL_CARD_SURFACE.WINDOW}
            width={WINDOW_CARD_WIDTH}
          />
          <SharingCard
            state={CALL_SHARE_STATE.SHARING}
            status={WORKING}
            surface={CALL_CARD_SURFACE.WINDOW}
            width={WINDOW_CARD_WIDTH}
          />
        </Stack>
      </CatalogSection>
    </>
  );
}

export const CALL_CONTROLS_EXAMPLE: Example = {
  id: "call",
  title: "Call controls",
  Render: CallControls,
};
