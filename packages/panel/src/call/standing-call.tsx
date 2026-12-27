import { agentAtWork } from "@repo/features/agent-status";
import { agentName, providerOf } from "@repo/features/model-label";
import { type StandingCall, VOICE_BOUNDS, VOICE_CALL_PRESS } from "@repo/features/voice-wire";
import { CallCard, type CallCardSurface } from "@repo/ui";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { appBridge } from "../app-bridge.js";
import { appPlatform } from "../app-platform.js";
import { useTaskListCollections, useTaskListRow } from "../task-list-collections.js";
import { useHeldThroughExit } from "../use-held-through-exit.js";
import { useVoiceCall } from "../voice-call.js";
import { type CallCardOf, type CallCardPresses, callCardOf } from "./call-card-of.js";
import { callShareOf, standingShareOf } from "./call-share-of.js";

const UNNAMED_AGENT = "Agent";

const StandingCardContext = createContext<CallCardOf | undefined>(undefined);

function bounded(words: string): string {
  return words.slice(0, VOICE_BOUNDS.MAX_CARD_CHARS);
}

function useListedFacts(agentId: string | undefined) {
  const collections = useTaskListCollections();
  const agent = useTaskListRow(collections.agents, agentId);

  return useMemo(
    () => ({
      agentName: agent === undefined ? UNNAMED_AGENT : agentName(agent),
      provider: agent === undefined ? undefined : providerOf(agent.model),
      face: agent?.face,
      status: agent?.status,
    }),
    [agent],
  );
}

export function StandingCallProvider({
  onShowAgent,
  onOpenOwnAgent,
  children,
}: {
  onShowAgent: (taskId: string, agentId: string) => void;
  onOpenOwnAgent: (agentId: string) => void;
  children: ReactNode;
}): React.JSX.Element {
  const voice = useVoiceCall();
  const { call } = voice;
  const facts = useListedFacts(call?.agentId);

  const working = facts.status !== undefined && agentAtWork(facts.status);
  const standingShare = useMemo(() => standingShareOf(voice.share), [voice.share]);

  const standing = useMemo<StandingCall | null>(() => {
    if (call === undefined) return null;
    const agent = working ? { agent: {} } : {};
    const provider = facts.provider === undefined ? {} : { provider: facts.provider };
    const face = facts.face === undefined ? {} : { face: facts.face };
    const share = standingShare === undefined ? {} : { share: standingShare };

    return {
      agentId: call.agentId,
      taskId: call.taskId,
      agentName: bounded(facts.agentName),
      ...provider,
      ...face,
      stage: call.stage,
      microphoneMuted: call.microphoneMuted,
      speakerMuted: call.speakerMuted,
      ...agent,
      ...share,
    };
  }, [call, facts.agentName, facts.provider, facts.face, working, standingShare]);

  useEffect(() => appPlatform().voiceCall?.(standing), [standing]);

  const latest = useRef({ voice, onShowAgent, onOpenOwnAgent });
  latest.current = { voice, onShowAgent, onOpenOwnAgent };

  const [presses] = useState<CallCardPresses>(() => ({
    setMicrophoneMuted: (muted) => latest.current.voice.setMicrophoneMuted(muted),
    setSpeakerMuted: (muted) => latest.current.voice.setSpeakerMuted(muted),
    end: () => latest.current.voice.end(),
    open: () => {
      const { voice: now, onShowAgent: show, onOpenOwnAgent: openOwn } = latest.current;
      const { call: standing } = now;

      if (standing === undefined) return;

      if (standing.taskId === null) openOwn(standing.agentId);
      else show(standing.taskId, standing.agentId);
    },
  }));

  useEffect(
    () =>
      appBridge().onVoiceCallPress((press) => {
        if (press.press === VOICE_CALL_PRESS.MICROPHONE) presses.setMicrophoneMuted(press.muted);
        else if (press.press === VOICE_CALL_PRESS.SPEAKER) presses.setSpeakerMuted(press.muted);
        else if (press.press === VOICE_CALL_PRESS.END) presses.end();
        else if (press.press === VOICE_CALL_PRESS.STOP_SHARING) latest.current.voice.share?.stop();
      }),
    [presses],
  );

  const share = useMemo(() => callShareOf(voice.share), [voice.share]);

  const value = useMemo<CallCardOf | undefined>(
    () =>
      standing === null
        ? undefined
        : { ...callCardOf(standing, presses), levels: voice.levels, share },
    [standing, presses, voice.levels, share],
  );

  return <StandingCardContext value={value}>{children}</StandingCardContext>;
}

export function useCallCardStanding(docked: boolean): boolean {
  const standing = useContext(StandingCardContext);

  return docked && standing !== undefined;
}

export function CallCardDock({
  docked,
  surface,
}: {
  docked: boolean;
  surface: CallCardSurface;
}): React.JSX.Element | null {
  const standing = useContext(StandingCardContext);
  const card = docked ? standing : undefined;

  const { held: drawn, onExited } = useHeldThroughExit(card);

  if (drawn === undefined) return null;

  return (
    <ReplayPrivate>
      <CallCard {...drawn} surface={surface} leaving={card === undefined} onLeft={onExited} />
    </ReplayPrivate>
  );
}
