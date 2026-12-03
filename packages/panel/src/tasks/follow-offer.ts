import { messageWords } from "@repo/features/agent-parts";
import { AGENT_SENDER, type AgentTranscriptMessage } from "@repo/features/agent-wire";
import { MENTION_KIND, mentionsIn } from "@repo/features/mention-link";
import type { WorkspaceMember } from "@repo/features/workspace-wire";
import { MESSAGE_ROLE, type TaskFollowerWire } from "@repo/wire";

export interface FollowOfferInput {
  readonly messages: readonly AgentTranscriptMessage[];
  readonly pending: readonly string[];
  readonly readerId: string | undefined;
  readonly followers: readonly TaskFollowerWire[] | undefined;
  readonly members: readonly WorkspaceMember[] | undefined;
  readonly declined: readonly string[];
}

function sentByReader(message: AgentTranscriptMessage, readerId: string): boolean {
  const { sentBy } = message;

  return (
    message.role === MESSAGE_ROLE.USER &&
    sentBy !== undefined &&
    sentBy.userId === readerId &&
    sentBy.agent !== true &&
    (sentBy.kind === undefined || sentBy.kind === AGENT_SENDER.MEMBER)
  );
}

function newestOwnWords(input: FollowOfferInput, readerId: string): string | undefined {
  const pending = input.pending.at(-1);

  if (pending !== undefined) return pending;
  const own = input.messages.findLast((message) => sentByReader(message, readerId));

  return own === undefined ? undefined : messageWords(own);
}

export function followOffer(input: FollowOfferInput): string | undefined {
  const { readerId, followers, members, declined } = input;

  if (readerId === undefined || followers === undefined || members === undefined) return undefined;
  const words = newestOwnWords(input, readerId);

  if (words === undefined) return undefined;

  for (const { mention } of mentionsIn(words, null)) {
    if (mention.kind !== MENTION_KIND.PERSON) continue;
    const { userId } = mention;

    if (
      userId !== readerId &&
      members.some((member) => member.userId === userId) &&
      !followers.some((follower) => follower.userId === userId) &&
      !declined.includes(userId)
    ) {
      return userId;
    }
  }

  return undefined;
}
