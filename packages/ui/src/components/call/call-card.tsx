import type { AnimationEvent, ReactNode } from "react";
import {
  CARD_CORNER,
  CARD_ELEMENT,
  CARD_LOOK,
  CARD_PADDING,
  CARD_SHADOW,
  Card,
} from "../card/card.js";
import { INLINE_REF_LOOK, InlineRef } from "../inline-ref/inline-ref.js";
import { KeepFocus } from "../keep-focus/keep-focus.js";
import { OneLine } from "../one-line/one-line.js";
import { TEXT_TONE, TEXT_VARIANT, Text } from "../text/text.js";
import {
  CallBar,
  type CallLevels,
  type CallMuteState,
  type CallShare,
  type CallStatus,
} from "./call-controls.js";
import {
  CallShareNote,
  CallShareStrip,
  CallShareWindowLine,
  callShareCaptioned,
} from "./call-share.js";

const CALL_CARD_LABEL = "Call";

export const CALL_CARD_SURFACE = {
  SIDEBAR: "sidebar",
  FLOATING: "floating",
  WINDOW: "window",
} as const;

export type CallCardSurface = (typeof CALL_CARD_SURFACE)[keyof typeof CALL_CARD_SURFACE];

function openLabel(name: string): string {
  return `Open ${name}`;
}

export interface CallAgent {
  readonly name: string;
  readonly tile: ReactNode;
}

const CARD =
  "ui-call-card flex flex-col gap-ui-4 px-ui-12 py-ui-8 text-label text-foreground animate-call-card-in data-[surface=sidebar]:mb-ui-8 data-[leaving=true]:pointer-events-none data-[leaving=true]:animate-call-card-out data-[surface=window]:w-call-window-card data-[surface=window]:animate-none data-[surface=window]:shadow-toast-dismiss in-data-[ui-profile=desktop]:data-[surface=window]:[-webkit-app-region:drag] in-data-[ui-profile=desktop]:data-[surface=window]:[&_button]:[-webkit-app-region:no-drag]";

function CallCardHead({
  agent,
  taskName,
  titled,
  share,
  onReturn,
}: {
  agent: CallAgent;
  taskName: string | undefined;
  titled: boolean;
  share: CallShare | undefined;
  onReturn: () => void;
}): React.JSX.Element {
  const captioned = callShareCaptioned(share);

  return (
    <div className="ui-call-card-head flex min-w-0 flex-col gap-ui-2">
      <span className="ui-call-card-agent flex min-w-0" title={titled ? agent.name : undefined}>
        <InlineRef
          look={INLINE_REF_LOOK.WASH}
          glyph={agent.tile}
          label={agent.name}
          pressLabel={openLabel(agent.name)}
          onPress={onReturn}
          hint={titled ? false : undefined}
        />
      </span>
      {captioned !== undefined ? (
        <CallShareWindowLine share={captioned} />
      ) : taskName === undefined ? null : (
        <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED} className="min-w-0">
          <OneLine>{taskName}</OneLine>
        </Text>
      )}
    </div>
  );
}

export function CallCard({
  agent,
  taskName,
  status,
  microphone,
  speaker,
  levels,
  share,
  surface,
  onReturn,
  onEnd,
  leaving = false,
  onLeft,
}: {
  agent: CallAgent;
  taskName: string | undefined;
  status: CallStatus | undefined;
  microphone: CallMuteState;
  speaker: CallMuteState;
  levels?: CallLevels | undefined;
  share?: CallShare | undefined;
  surface: CallCardSurface;
  onReturn: () => void;
  onEnd: () => void;
  leaving?: boolean | undefined;
  onLeft?: (() => void) | undefined;
}): React.JSX.Element {
  const left = (event: AnimationEvent<HTMLElement>) => {
    if (leaving && event.target === event.currentTarget) onLeft?.();
  };

  const inWindow = surface === CALL_CARD_SURFACE.WINDOW;

  const body = (
    <>
      <CallCardHead
        agent={agent}
        taskName={taskName}
        titled={inWindow}
        share={inWindow ? share : undefined}
        onReturn={onReturn}
      />
      <div>
        {inWindow ? null : <CallShareNote share={share} />}
        {inWindow ? null : <CallShareStrip agentName={agent.name} share={share} />}
        <CallBar
          status={status}
          microphone={microphone}
          speaker={speaker}
          levels={levels}
          share={share}
          onEnd={onEnd}
          titled={inWindow}
        />
      </div>
    </>
  );

  return (
    <Card
      as={CARD_ELEMENT.SECTION}
      look={CARD_LOOK.RAISED}
      corner={CARD_CORNER.DIALOG}
      padding={CARD_PADDING.NONE}
      shadow={CARD_SHADOW.MENU}
      className={CARD}
      aria-label={CALL_CARD_LABEL}
      data-surface={surface}
      data-leaving={String(leaving)}
      onAnimationEnd={left}
    >
      {inWindow ? <KeepFocus className="contents">{body}</KeepFocus> : body}
    </Card>
  );
}
