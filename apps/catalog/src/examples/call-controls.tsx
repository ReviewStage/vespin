import { MODEL_PROVIDER } from "@repo/features/models-wire";
import {
  AVATAR_OUTLINE,
  AVATAR_SIZE,
  Avatar,
  BUTTON_CORNERS,
  type ButtonCorners,
  CALL_CARD_SURFACE,
  CALL_DEVICE,
  CallBar,
  CallCard,
  type CallCardSurface,
  type CallDevice,
  type CallLevels,
  CallMute,
  type CallStatus,
  EndCallButton,
  GAP,
  HarnessMark,
  Inline,
  Stack,
  TalkButton,
  WorkingMark,
} from "@repo/ui";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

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

function OwnedBar({
  status,
  width,
  muted = false,
}: {
  status: CallStatus;
  width: number;
  muted?: boolean;
}): React.JSX.Element {
  const mutes = useMutes(muted);

  return (
    <div style={{ width }}>
      <CallBar status={status} {...mutes} onEnd={stay} />
    </div>
  );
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
}: {
  status: CallStatus;
  width: number;
  surface: CallCardSurface;
  muted?: boolean;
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
        surface={surface}
        onReturn={stay}
        onEnd={stay}
      />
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
      <CatalogSection id="call-talk" title="Talk, and Talk with no OpenAI API key">
        <Inline gap={GAP.CONTROL}>
          <TalkButton onPress={stay} />
          <TalkButton keyMissing onPress={stay} />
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
        title="The call bar connecting, idle, thinking, working, and muted, then at its narrowest"
      >
        <Stack gap={GAP.SECTION}>
          <OwnedBar status={CONNECTING} width={320} />
          <OwnedBar status={IDLE} width={320} />
          <OwnedBar status={THINKING} width={320} />
          <OwnedBar status={WORKING} width={320} />
          <OwnedBar status={IDLE} width={320} muted />
          <OwnedBar status={WORKING} width={200} />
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
    </>
  );
}

export const CALL_CONTROLS_EXAMPLE: Example = {
  id: "call",
  title: "Call controls",
  Render: CallControls,
};
