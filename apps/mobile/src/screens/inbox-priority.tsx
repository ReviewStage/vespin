import { PRIORITY_WORDS } from "@repo/features/inbox-priority-model";
import { agentName as agentNameOf, providerOf } from "@repo/features/model-label";
import { SIDEBAR_AGENT_HEAD } from "@repo/features/sidebar-agents-model";
import {
  FEED_NOTICE_TONE,
  type FeedListSection,
  FeedNotice,
  type FeedReadFailure,
  FeedReplyPress,
  GLYPH,
  type ListScopes,
} from "@repo/ui-native";
import type { ReactNode } from "react";
import type { InboxFeedShown, PhoneFeedEntry } from "../inbox/use-inbox-feed.js";
import { type PriorityBannerShown, useInboxPriority } from "../inbox/use-inbox-priority.js";
import type { Later } from "../later/use-later.js";
import { InboxFeedList } from "./inbox-feed.js";
import type { useRemind } from "./inbox-remind.js";

function PriorityBanner({
  banner,
  onReprioritize,
}: {
  readonly banner: PriorityBannerShown;
  readonly onReprioritize: () => void;
}) {
  const { chief } = banner;

  return (
    <FeedNotice
      title={chief === undefined ? SIDEBAR_AGENT_HEAD.CHIEF_OF_STAFF : agentNameOf(chief)}
      agent={{
        face: chief?.face ?? undefined,
        harness: chief === undefined ? undefined : providerOf(chief.model),
      }}
      words={banner.words}
      at={banner.rankedAt}
      tone={FEED_NOTICE_TONE.NEWS}
      onOpen={onReprioritize}
      foot={
        banner.ranking ? undefined : (
          <FeedReplyPress
            words={PRIORITY_WORDS.REPRIORITIZE}
            glyph={GLYPH.RETRY}
            asks
            onPress={onReprioritize}
          />
        )
      }
    />
  );
}

function unplaced(
  sections: readonly FeedListSection<PhoneFeedEntry>[],
  placed: ReadonlySet<string>,
): readonly FeedListSection<PhoneFeedEntry>[] {
  return sections.flatMap((section) => {
    const entries = section.entries.filter((entry) => !placed.has(entry.key));

    return entries.length === 0 ? [] : [{ ...section, entries }];
  });
}

export function InboxPriorityList({
  shown,
  scopes,
  rest,
  onOpenItem,
  onRefresh,
  later,
  removeDue,
  failure,
  empty,
}: {
  readonly shown: InboxFeedShown;
  readonly scopes: ListScopes | undefined;
  readonly rest: readonly FeedListSection<PhoneFeedEntry>[];
  readonly onOpenItem: (id: string) => void;
  readonly onRefresh: () => Promise<void>;
  readonly later: Pick<Later, "clearDue">;
  readonly removeDue: ReturnType<typeof useRemind>["removeDue"];
  readonly failure: FeedReadFailure | undefined;
  readonly empty: ReactNode;
}) {
  const priority = useInboxPriority(shown);
  const sections = [...priority.sections, ...unplaced(rest, priority.placed)];
  const listing = sections.some((section) => section.entries.length > 0);
  const { banner } = priority;

  return (
    <InboxFeedList
      sections={sections}
      scopes={scopes}
      order={priority.order}
      notice={
        banner === undefined ? undefined : (
          <PriorityBanner banner={banner} onReprioritize={priority.reprioritize} />
        )
      }
      marks={priority.marks}
      readerId={shown.readerId}
      workspaceId={shown.workspaceId}
      onOpenItem={onOpenItem}
      onRefresh={onRefresh}
      later={later}
      removeDue={removeDue}
      failure={listing ? failure : undefined}
      empty={listing ? undefined : empty}
      onAtEnd={undefined}
    />
  );
}
