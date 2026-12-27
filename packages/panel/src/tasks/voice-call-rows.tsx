import { messageWords } from "@repo/features/agent-parts";
import type { AgentSender, AgentTranscriptMessage } from "@repo/features/agent-wire";
import { TIME_LOOK } from "@repo/features/time-look";
import type { CallSpan } from "@repo/features/voice-call-lines";
import { CALL_MARK_WORDS, callLengthWords } from "@repo/features/voice-call-words";
import {
  CALL_MARK_END,
  CallMark,
  MESSAGE_LINE_ALIGN,
  MESSAGE_LINE_INSET,
  MessageLine,
} from "@repo/ui";
import { MESSAGE_ROLE } from "@repo/wire";
import { Fragment } from "react";
import type { Actor } from "../actor-model.js";
import { ActorRef } from "../actor-ref.js";
import { Message, MessageContent } from "../ai-elements/message.js";
import { Time } from "../time.js";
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
        time={
          message.sentAt === undefined ? undefined : (
            <Time at={message.sentAt} look={TIME_LOOK.DAY} />
          )
        }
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
