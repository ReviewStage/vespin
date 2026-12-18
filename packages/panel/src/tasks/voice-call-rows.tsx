import { messageWords } from "@repo/features/agent-parts";
import type { AgentSender, AgentTranscriptMessage } from "@repo/features/agent-wire";
import { workingTime } from "@repo/features/time-format";
import type { CallSpan } from "@repo/features/voice-call-lines";
import { CALL_MARK_WORDS, callLengthWords } from "@repo/features/voice-call-words";
import {
  CALL_MARK_END,
  CallMark,
  MESSAGE_LINE_ALIGN,
  MESSAGE_LINE_INSET,
  MessageLine,
  TIME_LOOK,
  Time,
} from "@repo/ui";
import type { Actor } from "@repo/ui/actor-model";
import { MESSAGE_ROLE } from "@repo/wire";
import { Fragment } from "react";
import { ActorRef } from "../actor-ref.js";
import { Message, MessageContent } from "../ai-elements/message.js";
import { type CallShareMark, SHARE_MARK_KIND } from "../call/share-marks.js";
import { STOPPED_MARK_WORDS, sharedMarkWords } from "../call/share-words.js";
import { CopyMessageAction } from "./copy-message.js";
import { TranscriptWords } from "./transcript-blocks.js";

export function VoiceLineRow({ message }: { message: AgentTranscriptMessage }): React.JSX.Element {
  const words = messageWords(message);

  return (
    <Message from={MESSAGE_ROLE.ASSISTANT} data-message-id={message.id}>
      <MessageContent>
        <TranscriptWords text={words} />
      </MessageContent>
      <MessageLine
        align={MESSAGE_LINE_ALIGN.START}
        inset={MESSAGE_LINE_INSET.FLUSH}
        at={message.sentAt}
        actions={<CopyMessageAction words={words} copyable={words !== ""} messageId={message.id} />}
      />
    </Message>
  );
}

export function CallStarts({
  spans,
  callerOf,
}: {
  spans: readonly CallSpan[] | undefined;
  callerOf: (caller: AgentSender) => Actor | undefined;
}): React.JSX.Element | null {
  if (spans === undefined) return null;

  return (
    <>
      {spans.map((span) => {
        const caller = span.caller === undefined ? undefined : callerOf(span.caller);

        return (
          <CallMark key={span.callId} end={CALL_MARK_END.START}>
            {caller === undefined ? (
              CALL_MARK_WORDS.STARTED
            ) : (
              <Fragment>
                <ActorRef actor={caller} />
                {CALL_MARK_WORDS.TEAMMATE_STARTED}
              </Fragment>
            )}
            {span.startedAt === undefined ? null : (
              <Fragment>
                <span aria-hidden="true">·</span>
                <Time at={span.startedAt} look={TIME_LOOK.DAY} />
              </Fragment>
            )}
          </CallMark>
        );
      })}
    </>
  );
}

export function CallEnds({
  spans,
  callerOf,
}: {
  spans: readonly CallSpan[] | undefined;
  callerOf: (caller: AgentSender) => Actor | undefined;
}): React.JSX.Element | null {
  if (spans === undefined) return null;

  return (
    <>
      {spans.map((span) => {
        const length = callLengthWords(span);
        const caller = span.caller === undefined ? undefined : callerOf(span.caller);

        return (
          <CallMark key={span.callId} end={CALL_MARK_END.END}>
            {caller === undefined ? (
              CALL_MARK_WORDS.ENDED
            ) : (
              <Fragment>
                <ActorRef actor={caller} />
                {CALL_MARK_WORDS.TEAMMATE_ENDED}
              </Fragment>
            )}
            {length === undefined ? null : (
              <Fragment>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{length}</span>
              </Fragment>
            )}
          </CallMark>
        );
      })}
    </>
  );
}

function ShareMarkWords({ mark }: { mark: CallShareMark }): React.JSX.Element {
  if (mark.kind === SHARE_MARK_KIND.SHARED) {
    return (
      <Fragment>
        {sharedMarkWords(mark.surface)}
        <span aria-hidden="true">·</span>
        <Time at={mark.at} look={TIME_LOOK.DAY} />
      </Fragment>
    );
  }

  return (
    <Fragment>
      {STOPPED_MARK_WORDS}
      <span aria-hidden="true">·</span>
      <span className="tabular-nums">{workingTime(mark.lengthMs)}</span>
    </Fragment>
  );
}

export function CallShareMarks({
  marks,
}: {
  marks: readonly CallShareMark[] | undefined;
}): React.JSX.Element | null {
  if (marks === undefined) return null;

  return (
    <>
      {marks.map((mark, at) => (
        <CallMark
          key={at}
          end={mark.kind === SHARE_MARK_KIND.SHARED ? CALL_MARK_END.SHARE : CALL_MARK_END.SHARE_END}
        >
          <ShareMarkWords mark={mark} />
        </CallMark>
      ))}
    </>
  );
}
