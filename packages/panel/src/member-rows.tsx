import { readerFirst } from "@repo/features/member-order";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { readFailedWords, TERM } from "@repo/features/words";
import type { WorkspaceMember } from "@repo/features/workspace-wire";
import { ErrorState, Spinner } from "@repo/ui";
import { memberActor, type PersonActor } from "@repo/ui/actor-model";
import { ACTOR_SIZE, ActorMark, PersonCard } from "./actor-ref.js";
import { unreadShown } from "./failure-report.js";
import type { Directory } from "./member-directory.js";

const YOU_WORD = "You";

export const PEOPLE_FILTER_WORDS = {
  ANYONE: "Anyone",
  ME: "Me",
} as const;

export function memberReadNote(
  reader: Pick<Directory, "reading" | "refused" | "retry">,
): React.ReactNode {
  if (reader.refused) {
    return (
      <ErrorState
        failure={unreadShown(FAILURE_SURFACE.MEMBERS_READ)}
        onRetry={reader.retry}
        title={readFailedWords(TERM.MEMBER.many)}
      />
    );
  }

  return reader.reading ? <Spinner delay label="Loading members" /> : undefined;
}

export interface MemberRow {
  readonly member: WorkspaceMember;
  readonly actor: PersonActor;
  readonly label: string;
  readonly icon: React.JSX.Element;
  readonly detail: string;
  readonly terms: readonly string[];
  readonly card: React.JSX.Element;
}

export function memberRows(
  members: readonly WorkspaceMember[] | undefined,
  readerId: string | undefined,
): readonly MemberRow[] {
  return readerFirst(members ?? [], readerId).map((member) => {
    const actor = memberActor(member, readerId);

    return {
      member,
      actor,
      label: member.name,
      icon: <ActorMark actor={actor} size={ACTOR_SIZE.INLINE} />,
      detail: actor.you ? YOU_WORD : member.email,
      terms: [member.name, member.email],
      card: <PersonCard actor={actor} />,
    };
  });
}
