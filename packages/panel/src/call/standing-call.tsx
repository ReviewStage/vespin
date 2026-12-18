import { TRANSCRIPT_KIND } from "@repo/features/agent-view";
import type { AgentTranscriptMessage } from "@repo/features/agent-wire";
import { callAgentLine } from "@repo/features/call-agent-line";
import { agentName, providerOf } from "@repo/features/model-label";
import {
  STANDING_SHARE_SURFACE,
  type StandingCall,
  VOICE_BOUNDS,
  VOICE_CALL_PRESS,
} from "@repo/features/voice-wire";
import { CallCard, type CallCardSurface, type CallShare } from "@repo/ui";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { useQuery } from "@tanstack/react-query";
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
import { transcriptQuery } from "../live-reads.js";
import { useTaskListCollections, useTaskListRow } from "../task-list-collections.js";
import { useHeldThroughExit } from "../use-held-through-exit.js";
import { useVoiceCall } from "../voice-call.js";
import { type CallCardOf, type CallCardPresses, callCardOf } from "./call-card-of.js";
import { CallPopOutCard, canPopOutCall, useCallPopOut } from "./call-pop-out.js";
import { callShareOf, standingShareOf } from "./call-share-of.js";

const UNNAMED_AGENT = "Agent";

const NO_MESSAGES: readonly AgentTranscriptMessage[] = [];

interface StandingCard {
  readonly agentId: string;
  readonly card: CallCardOf;
}

const StandingCardContext = createContext<StandingCard | undefined>(undefined);

const CallAgentShownContext = createContext<string | undefined>(undefined);

const CallShareContext = createContext<CallShare | undefined>(undefined);

export const CallAgentShown = CallAgentShownContext.Provider;

function bounded(words: string): string {
  return words.slice(0, VOICE_BOUNDS.MAX_CARD_CHARS);
}

function useListedFacts(taskId: string | null | undefined, agentId: string | undefined) {
  const collections = useTaskListCollections();
  const task = useTaskListRow(collections.tasks, taskId ?? undefined);
  const agent = useTaskListRow(collections.agents, agentId);

  return useMemo(
    () => ({
      agentName: agent === undefined ? UNNAMED_AGENT : agentName(agent),
      provider: agent === undefined ? undefined : providerOf(agent.model),
      face: agent?.face,
      taskName: task?.name,
      status: agent?.status,
    }),
    [task, agent],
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
  const facts = useListedFacts(call?.taskId, call?.agentId);

  const messages = useQuery({
    ...transcriptQuery(
      call === undefined ? undefined : { kind: TRANSCRIPT_KIND.AGENT, agentId: call.agentId },
    ),
  }).data?.messages;

  const line = callAgentLine(facts.status, messages ?? NO_MESSAGES);
  const action = line?.action;
  const working = line !== undefined;
  const standingShare = useMemo(() => standingShareOf(voice.share), [voice.share]);

  const standing = useMemo<StandingCall | null>(() => {
    if (call === undefined) return null;
    const agent = working ? { agent: action === undefined ? {} : { action: bounded(action) } } : {};
    const provider = facts.provider === undefined ? {} : { provider: facts.provider };
    const face = facts.face === undefined ? {} : { face: facts.face };
    const taskName = facts.taskName === undefined ? {} : { taskName: bounded(facts.taskName) };
    const share = standingShare === undefined ? {} : { share: standingShare };

    return {
      agentId: call.agentId,
      taskId: call.taskId,
      agentName: bounded(facts.agentName),
      ...provider,
      ...face,
      ...taskName,
      stage: call.stage,
      microphoneMuted: call.microphoneMuted,
      speakerMuted: call.speakerMuted,
      ...agent,
      ...share,
    };
  }, [
    call,
    facts.agentName,
    facts.provider,
    facts.face,
    facts.taskName,
    working,
    action,
    standingShare,
  ]);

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

  const apart = standingShare?.surface !== STANDING_SHARE_SURFACE.SCREEN;
  const popOut = useCallPopOut(call !== undefined && apart);
  const poppable = canPopOutCall() && apart;

  const share = useMemo(
    () => callShareOf(voice.share, poppable ? popOut.popOut : undefined),
    [voice.share, poppable, popOut.popOut],
  );

  const card = useMemo<CallCardOf | undefined>(
    () =>
      standing === null
        ? undefined
        : { ...callCardOf(standing, presses), levels: voice.levels, share },
    [standing, presses, voice.levels, share],
  );

  const value = useMemo<StandingCard | undefined>(
    () =>
      standing === null || card === undefined ? undefined : { agentId: standing.agentId, card },
    [standing, card],
  );

  return (
    <StandingCardContext value={value}>
      <CallShareContext value={standing === null ? undefined : share}>
        {children}
        <CallPopOutCard popped={popOut.popped} card={card} />
      </CallShareContext>
    </StandingCardContext>
  );
}

export function useCallShare(): CallShare | undefined {
  return useContext(CallShareContext);
}

export function useCallCardStanding(docked: boolean): boolean {
  const standing = useContext(StandingCardContext);
  const agentShown = useContext(CallAgentShownContext);

  return docked && standing !== undefined && standing.agentId !== agentShown;
}

export function CallCardDock({
  docked,
  surface,
}: {
  docked: boolean;
  surface: CallCardSurface;
}): React.JSX.Element | null {
  const standing = useContext(StandingCardContext);
  const agentShown = useContext(CallAgentShownContext);

  const card =
    docked && standing !== undefined && standing.agentId !== agentShown ? standing.card : undefined;

  const { held: drawn, onExited } = useHeldThroughExit(card);

  if (drawn === undefined) return null;

  return (
    <ReplayMask>
      <CallCard {...drawn} surface={surface} leaving={card === undefined} onLeft={onExited} />
    </ReplayMask>
  );
}
