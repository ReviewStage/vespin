import type { ReactionGroup } from "@repo/features/agent-wire";
import {
  ADD_REACTION_WORDS,
  REACTION_FACES,
  reactedWords,
} from "@repo/features/pull-request-model";
import { PULL_REQUEST_ACTION, REACTION } from "@repo/features/pull-request-write-wire";
import { GLYPH, githubFace, type ReactionPill, type RowSubmenu } from "@repo/ui-native";
import type { PullRequestWrites } from "./use-pull-request.js";

export function reactionMenu(
  subject: string | undefined,
  reactions: readonly ReactionGroup[] | undefined,
  writes: PullRequestWrites,
): readonly RowSubmenu[] {
  if (subject === undefined) return [];

  const mine = new Set(
    (reactions ?? []).filter((each) => each.mine === true).map((each) => each.content),
  );

  return [
    {
      label: ADD_REACTION_WORDS,
      symbol: GLYPH.REACT,
      choices: Object.values(REACTION).map((content) => ({
        label: REACTION_FACES[content].item,
        emoji: REACTION_FACES[content].emoji,
        on: mine.has(content),
        onPress: () =>
          void writes.write({
            action: mine.has(content)
              ? PULL_REQUEST_ACTION.REMOVE_REACTION
              : PULL_REQUEST_ACTION.ADD_REACTION,
            subject,
            content,
          }),
      })),
    },
  ];
}

const REMOVE_REACTION_WORDS = "Remove reaction";

export function reactionPills(
  subject: string | undefined,
  reactions: readonly ReactionGroup[] | undefined,
  writes: PullRequestWrites,
  pressable: boolean,
): readonly ReactionPill[] {
  return (reactions ?? []).map((each) => {
    const face = REACTION_FACES[each.content];
    const mine = each.mine === true;
    const names = (each.by ?? []).map((person) => githubFace(person).name);

    const press =
      !pressable || subject === undefined
        ? undefined
        : {
            label: mine ? REMOVE_REACTION_WORDS : `${ADD_REACTION_WORDS}: ${face.item}`,
            onPress: () =>
              void writes.write({
                action: mine
                  ? PULL_REQUEST_ACTION.REMOVE_REACTION
                  : PULL_REQUEST_ACTION.ADD_REACTION,
                subject,
                content: each.content,
              }),
          };

    return {
      key: each.content,
      emoji: face.emoji,
      count: each.count,
      mine,
      who: reactedWords(names, each.count, face.name),
      press,
    };
  });
}
