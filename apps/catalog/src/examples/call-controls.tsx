import { MODEL_PROVIDER } from "@repo/features/models-wire";
import {
  AVATAR_OUTLINE,
  AVATAR_SIZE,
  Avatar,
  CALL_CARD_SURFACE,
  CALL_DEVICE,
  CALL_SHARE_STATE,
  CallBar,
  CallButton,
  CallCard,
  type CallCardSurface,
  type CallDevice,
  type CallLevels,
  CallMute,
  type CallShare,
  CallShareButton,
  type CallShareSource,
  type CallShareState,
  CallShareStrip,
  type CallStatus,
  EndCallButton,
  GAP,
  HarnessMark,
  Inline,
  SharePicker,
  Stack,
  WorkingMark,
} from "@repo/ui";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";
import { SHARE_SOURCES } from "./share-fixtures";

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

const SHARED_WINDOW: CallShareSource = { name: "Safari", preview: undefined };

const SHARED_UNNAMED: CallShareSource = { name: undefined, preview: undefined };

interface OwnedShare {
  readonly share: CallShare;
  readonly start: (source: CallShareSource) => void;
}

function useShare(initial: CallShareSource | undefined, pick?: () => void): OwnedShare {
  const [source, setSource] = useState(initial);

  const share: CallShare =
    source === undefined
      ? { state: CALL_SHARE_STATE.IDLE, onShare: pick ?? (() => setSource(SHARED_WINDOW)) }
      : { state: CALL_SHARE_STATE.SHARING, source, onStop: () => setSource(undefined) };

  return { share, start: setSource };
}

function OwnedShareButton({ shared }: { shared?: CallShareSource | undefined }): React.JSX.Element {
  const { share } = useShare(shared);

  return <CallShareButton share={share} />;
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
  const shared = useShare(share === CALL_SHARE_STATE.SHARING ? SHARED_WINDOW : undefined);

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

function SharingDock({
  shared,
  status = WORKING,
}: {
  shared?: CallShareSource | undefined;
  status?: CallStatus;
}): React.JSX.Element {
  const [picking, setPicking] = useState(false);
  const owned = useShare(shared, () => setPicking(true));

  return (
    <>
      <OwnedCard
        status={status}
        width={280}
        surface={CALL_CARD_SURFACE.FLOATING}
        share={owned.share}
      />
      <SharePicker
        open={picking}
        agentName={AGENT_NAME}
        sources={SHARE_SOURCES}
        onShare={(source) => {
          setPicking(false);
          owned.start({ name: source.name, preview: undefined });
        }}
        onCancel={() => setPicking(false)}
      />
    </>
  );
}

const COMPOSER_HEAD_WIDTH = 480;

function ComposerShareHead(): React.JSX.Element {
  const { share } = useShare(SHARED_WINDOW);

  return (
    <div style={{ width: COMPOSER_HEAD_WIDTH }}>
      <CallShareStrip share={share} />
    </div>
  );
}

const SPEAKING: CallLevels = (draw) => {
  draw({ you: 0.5, voice: 1 });

  return () => undefined;
};

function OwnedMute({
  device,
  on = false,
  levels,
}: {
  device: CallDevice;
  on?: boolean;
  levels?: CallLevels;
}): React.JSX.Element {
  const [muted, setMuted] = useState(on);

  return (
    <CallMute
      device={device}
      muted={muted}
      levels={levels}
      onPress={() => setMuted((was) => !was)}
    />
  );
}

function CallControls(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="call-start" title="Call">
        <Inline gap={GAP.CONTROL}>
          <CallButton onPress={stay} />
        </Inline>
      </CatalogSection>
      <CatalogSection id="call-controls" title="Mutes, both muted, and End call">
        <Inline gap={GAP.CONTROL}>
          <OwnedMute device={CALL_DEVICE.SPEAKER} />
          <OwnedMute device={CALL_DEVICE.MICROPHONE} />
          <OwnedMute device={CALL_DEVICE.SPEAKER} on />
          <OwnedMute device={CALL_DEVICE.MICROPHONE} on />
          <EndCallButton onPress={stay} />
        </Inline>
      </CatalogSection>
      <CatalogSection id="call-share" title="Share a window and stop sharing">
        <Inline gap={GAP.CONTROL}>
          <OwnedShareButton />
          <OwnedShareButton shared={SHARED_WINDOW} />
        </Inline>
      </CatalogSection>
      <CatalogSection
        id="call-rings"
        title="Mutes ringed as each voice speaks: the voice loud, the caller at half, and a muted microphone, which rings for nobody"
      >
        <Inline gap={GAP.CONTROL}>
          <OwnedMute device={CALL_DEVICE.SPEAKER} levels={SPEAKING} />
          <OwnedMute device={CALL_DEVICE.MICROPHONE} levels={SPEAKING} />
          <OwnedMute device={CALL_DEVICE.MICROPHONE} levels={SPEAKING} on />
        </Inline>
      </CatalogSection>
      <CatalogSection
        id="call-bar"
        title="The call bar connecting, idle, thinking, working, and muted, then at its narrowest, then with the share control idle and sharing"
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
        id="call-dock-share"
        title="The call dock ready to share, sharing a window, and sharing with no name"
      >
        <Stack gap={GAP.SECTION}>
          <SharingDock />
          <SharingDock shared={SHARED_WINDOW} />
          <SharingDock shared={SHARED_UNNAMED} status={THINKING} />
        </Stack>
      </CatalogSection>
      <CatalogSection
        id="call-share-head"
        title="The sharing strip on its own, as the Talk view's composer draws it above the message"
      >
        <ComposerShareHead />
      </CatalogSection>
    </>
  );
}

export const CALL_CONTROLS_EXAMPLE: Example = {
  id: "call",
  title: "Call controls",
  Render: CallControls,
};
