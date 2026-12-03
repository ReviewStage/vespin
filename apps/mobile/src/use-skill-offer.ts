/**
 * use-skill-offer.ts -- the skills a `/` being typed offers in any of the app's composers, an agent's own and New task's and New agent's sheets alike, as the panel's box offers them.
 *
 * A `/` starting the word the words end with offers the skills of the place
 * they go (`TASKS_SKILLS`): a task's repository by the task, or, for a task
 * not made yet, the workspace's and the repository it starts in, as the
 * panel's New task reads them. They are read the first time one is typed,
 * kept a minute for the place under the account signed in, and narrowed as
 * the name is typed (`@repo/features/skill-mention`'s `skillOffer`); a
 * press writes the skill's `/name` in the word's place, which the agent
 * loads before it acts. Note that a field hands no caret, so the word is
 * the one the words end with, which is where the caret stands as a `/` is
 * typed.
 */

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

/** Where the skills read are kept among the app's queries. */
const QUERY_ROOT = "repository-skills";

/** How long a read of a place's skills stands before a `/` reads them again, as the panel's list reads them again behind. */
const SKILLS_FRESH_MS = 60_000;

/** The skills a `/` being typed offers, what stands in their place where none is offered, and the press that writes one. */
interface SkillsOffered extends SkillOffer {
  /** The name typed after the `/` it answers, which a native list holds a pick to, so it never acts on a row the words have moved past. */
  readonly query: string;
  /** Writes the skill's `/name` in the `/` word's place. */
  readonly pick: (name: string) => void;
}

/** What a `/` offers in a composer: what the `/` word the words end with offers, what a bare `/` offers, held once the field has settled into the keyboard, and the name typed. */
export interface SkillsState {
  /** What the `/` word offers; none while no `/` word ends the words. */
  readonly offered: SkillsOffered | undefined;
  /** What a bare `/` offers, which a native list stands the moment a `/` is typed; none while the field is not settled into the keyboard or no skills are offered here. */
  readonly bare: (SkillOffer & { readonly query: string }) | undefined;
  /** The name typed after the `/` the words end with; none while no `/` word ends them. */
  readonly typed: string | undefined;
}

/**
 * The skills the `/` word `words` end with offers, read for `place`, a pick
 * handing the words with the skill written in to `onWords`; none while no
 * `/` word ends them or no place is known; and what a bare `/` offers,
 * read once the field that `focused` names has settled into the keyboard, so
 * a native list stands it the moment a `/` is typed rather than once the read
 * lands.
 */
export function useSkillOffer(
  words: string,
  onWords: (words: string) => void,
  place: TasksSkillsParams | undefined,
  focused: boolean,
): SkillsState {
  const acts = useHostActs();

  // Note that the read is kept under the account signed in, so another account's never offers from it.
  const { data: accountId } = useQuery({
    ...appStateQuery,
    select: (state) => signedInAccountId(state.account),
  });

  const mention = useMemo(() => mentionAt(words, words.length), [words]);
  const asks = mention !== undefined && place !== undefined;
  const settled = useSettledFocus(focused);
  // Note that the place's skills are read ahead once the field has settled into the keyboard, so a bare `/` stands its list on the keystroke.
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

  // Note that what a bare `/` offers is built once each time the read moves, never at each key, as the native list keeps it.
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
