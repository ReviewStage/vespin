import type { ReactionGroup } from "@repo/features/agent-wire";
import type { RepositoryOverviewConversationAnswerView } from "@repo/features/pull-request-view";
import { REACTION, type Reaction } from "@repo/features/pull-request-write-wire";

const REACTION_ORDER: readonly Reaction[] = Object.values(REACTION);

export interface Reacting {
  readonly subject: string;
  readonly content: Reaction;
  readonly mine: boolean;
}

interface Reacted {
  readonly subject?: string | undefined;
  readonly reactions?: readonly ReactionGroup[] | undefined;
}

function reactionsLaid(
  reactions: readonly ReactionGroup[],
  { content, mine }: Reacting,
  readerId: string | undefined,
): readonly ReactionGroup[] {
  const held = reactions.find((reaction) => reaction.content === content);
  const isReader = (person: { readonly userId?: string }) => person.userId === readerId;
  const isMine = held?.mine ?? held?.by?.some(isReader) ?? false;

  if (isMine === mine) return reactions;
  const count = (held?.count ?? 0) + (mine ? 1 : -1);
  const rest = reactions.filter((reaction) => reaction.content !== content);

  if (count <= 0) return rest;
  const by = mine ? held?.by : held?.by?.filter((person) => !isReader(person));

  return [...rest, { content, count, mine, ...(by === undefined ? undefined : { by }) }].sort(
    (a, b) => REACTION_ORDER.indexOf(a.content) - REACTION_ORDER.indexOf(b.content),
  );
}

function subjectLaid<Subject extends Reacted>(
  subject: Subject,
  reacting: Reacting,
  readerId: string | undefined,
): Subject {
  if (subject.subject !== reacting.subject) return subject;

  return { ...subject, reactions: reactionsLaid(subject.reactions ?? [], reacting, readerId) };
}

export function reactingLaid(
  answer: RepositoryOverviewConversationAnswerView,
  reacting: Reacting,
  readerId: string | undefined,
): RepositoryOverviewConversationAnswerView {
  if ("failure" in answer || answer.pullRequest === null) return answer;

  const isOn = (comment: Reacted) => comment.subject === reacting.subject;

  const conversation = answer.pullRequest.conversation.map((entry) => {
    const laid = subjectLaid(entry, reacting, readerId);

    if (laid.threads?.some(({ comments }) => comments.some(isOn)) !== true) return laid;

    return {
      ...laid,
      threads: laid.threads.map((thread) => ({
        ...thread,
        comments: thread.comments.map((comment) => subjectLaid(comment, reacting, readerId)),
      })),
    };
  });

  return { ...answer, pullRequest: { ...answer.pullRequest, conversation } };
}
