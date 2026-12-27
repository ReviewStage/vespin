import { slackEmojiIndex } from "@repo/features/slack-emoji";
import { queryOptions, useQuery } from "@tanstack/react-query";
import { QUERY_ROOT } from "../query-keys.js";

export const slackEmojiQuery = queryOptions({
  queryKey: [QUERY_ROOT.SLACK_EMOJI],
  queryFn: () =>
    import("@repo/features/slack-emoji-names").then((module) =>
      slackEmojiIndex(module.SLACK_EMOJI_NAMES),
    ),
  staleTime: Number.POSITIVE_INFINITY,
  gcTime: Number.POSITIVE_INFINITY,
  retry: false,
});

export interface NamedEmoji {
  readonly emoji: string | undefined;
  readonly unknown: boolean;
}

export function useNamedEmoji(name: string | undefined): NamedEmoji {
  const { data, isPending } = useQuery({ ...slackEmojiQuery, enabled: name !== undefined });
  const emoji = name === undefined ? undefined : data?.byName(name)?.emoji;

  return { emoji, unknown: emoji === undefined && !isPending };
}
