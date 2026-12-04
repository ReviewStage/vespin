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
import { useSettledFocus } from "./use-settled-focus.js";

const QUERY_ROOT = "repository-skills";

const SKILLS_FRESH_MS = 60_000;

interface SkillsOffered extends SkillOffer {
  readonly query: string;
  readonly pick: (name: string) => void;
}

export interface SkillsState {
  readonly offered: SkillsOffered | undefined;
  readonly bare: (SkillOffer & { readonly query: string }) | undefined;
  readonly typed: string | undefined;
}

export function useSkillOffer(
  words: string,
  onWords: (words: string) => void,
  place: TasksSkillsParams | undefined,
  focused: boolean,
): SkillsState {
  const acts = useHostActs();

  const { data: accountId } = useQuery({
    ...appStateQuery,
    select: (state) => signedInAccountId(state.account),
  });

  const mention = useMemo(() => mentionAt(words, words.length), [words]);
  const asks = mention !== undefined && place !== undefined;
  const settled = useSettledFocus(focused);
  const ahead = place !== undefined && settled;

  const { data: read } = useQuery({
    queryKey: [QUERY_ROOT, accountId, place],
    enabled: asks || ahead,
    staleTime: SKILLS_FRESH_MS,
    queryFn: (): Promise<SkillsRead> =>
      acts[ACT_KIND.TASKS_SKILLS](place ?? { taskId: "" }).then(skillsReadOf, (cause: unknown) => {
        console.error("The skills were not read.", cause);

        return { unread: SKILLS_UNANSWERED };
      }),
  });

  const bare = useMemo(
    () => (ahead ? { ...skillOffer(read, ""), query: "" } : undefined),
    [ahead, read],
  );

  return {
    offered: asks
      ? {
          ...skillOffer(read, mention.query),
          query: mention.query,
          pick: (name) => {
            onWords(`${words.slice(0, mention.start)}${skillWord(name)} `);
            buzz(BUZZ.SELECTION);
          },
        }
      : undefined,
    bare,
    typed: asks ? mention.query : undefined,
  };
}
