import { signedInAccountId } from "@repo/credentials/snapshot";
import {
  mentionAt,
  SKILLS_UNANSWERED,
  type SkillOffer,
  type SkillsRead,
  skillOffer,
  skillsReadOf,
} from "@repo/features/skill-mention";
import { skillWord } from "@repo/features/skill-word";
import type { TasksSkillsParams } from "@repo/features/tasks-view";
import { ACT_KIND } from "@repo/host/acts";
import { BUZZ, buzz } from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { appStateQuery } from "./host/app-state-query.js";
import { useHostActs } from "./host/host-provider.js";

const QUERY_ROOT = "repository-skills";

const SKILLS_FRESH_MS = 60_000;

export interface SkillsOffered extends SkillOffer {
  readonly pick: (name: string) => void;
}

export function useSkillOffer(
  words: string,
  onWords: (words: string) => void,
  place: TasksSkillsParams | undefined,
): SkillsOffered | undefined {
  const acts = useHostActs();

  const { data: accountId } = useQuery({
    ...appStateQuery,
    select: (state) => signedInAccountId(state.account),
  });

  const mention = useMemo(() => mentionAt(words, words.length), [words]);
  const asks = mention !== undefined && place !== undefined;

  const { data: read } = useQuery({
    queryKey: [QUERY_ROOT, accountId, place],
    enabled: asks,
    staleTime: SKILLS_FRESH_MS,
    queryFn: (): Promise<SkillsRead> =>
      acts[ACT_KIND.TASKS_SKILLS](place ?? { taskId: "" }).then(skillsReadOf, (cause: unknown) => {
        console.error("The skills were not read.", cause);

        return { unread: SKILLS_UNANSWERED };
      }),
  });

  if (!asks) return undefined;

  return {
    ...skillOffer(read, mention.query),
    pick: (name) => {
      onWords(`${words.slice(0, mention.start)}${skillWord(name)} `);
      buzz(BUZZ.SELECTION);
    },
  };
}
