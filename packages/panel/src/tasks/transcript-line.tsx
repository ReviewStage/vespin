import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import type { AgentSender } from "@repo/features/agent-wire";
import { ChannelMessage, TIME_LOOK, Time } from "@repo/ui";
import { type Actor, accountActor } from "@repo/ui/actor-model";
import type { ReactNode } from "react";
import { ACTOR_SIZE, ActorRef } from "../actor-ref.js";
import { useMemberDirectory, usePerson } from "../member-directory.js";
import { selectAccount, useAppStateSlice } from "../use-app-state.js";

export function useOwnLineWriter(sentBy: AgentSender | undefined): Actor {
  const { members, readerId } = useMemberDirectory();
  const account = useAppStateSlice(selectAccount);
  const userId = sentBy?.userId ?? readerId;
  const name = sentBy?.name ?? members?.find((member) => member.userId === userId)?.name ?? "";
  const person = usePerson(userId === undefined ? undefined : { userId, name });

  const named = sentBy?.userId !== undefined || name !== "";

  if (named || account?.status !== ACCOUNT_STATUS.SIGNED_IN) return person;

  return accountActor(account);
}

export function TranscriptLine({
  writer,
  name,
  received,
  at,
  actions,
  under,
  faded = false,
  messageId,
  undelivered = false,
  replayStep,
  children,
}: {
  writer: Actor;
  name?: ReactNode;
  received: boolean;
  at: number | undefined;
  actions?: ReactNode;
  under?: ReactNode;
  faded?: boolean | undefined;
  messageId?: string | undefined;
  undelivered?: boolean | undefined;
  replayStep?: string | undefined;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <div
      className={`transcript-line ${received ? "is-received" : "is-user"}`}
      data-message-id={messageId}
      data-undelivered={undelivered ? "" : undefined}
      data-replay-step={replayStep}
    >
      <ChannelMessage
        avatar={<ActorRef actor={writer} size={ACTOR_SIZE.CARD} faceOnly />}
        name={name ?? <ActorRef actor={writer} nameOnly byName />}
        at={at === undefined ? undefined : <Time at={at} look={TIME_LOOK.DAY} />}
        sentAt={at}
        actions={actions}
        under={under}
        faded={faded}
      >
        {children}
      </ChannelMessage>
    </div>
  );
}
