import { loadingWords } from "@repo/features/words";
import {
  ChannelMessage,
  FeedCardSkeleton,
  SKELETON_KIND,
  Skeleton,
  SkeletonRegion,
} from "@repo/ui";
import type { ReactNode, Ref } from "react";

const READING = loadingWords("your inbox");

const FEED_SKELETON_CARDS = [
  { place: "120px", messages: [["92%", "64%"], ["48%"]] },
  { place: "96px", messages: [["72%"]] },
  { place: "140px", messages: [["88%", "40%"], ["56%"]] },
] as const;

const SKELETON_NAME = "112px";
const SKELETON_TIME = "40px";

export function FeedCards({ children }: { children: ReactNode }): React.JSX.Element {
  return <div className="inbox-feed-cards flex min-w-0 flex-col gap-block-gap">{children}</div>;
}

export function InboxFeedSkeleton(): React.JSX.Element {
  return (
    <SkeletonRegion label={READING}>
      <FeedCards>
        {FEED_SKELETON_CARDS.map((card, at) => (
          <FeedCardSkeleton key={at} place={card.place}>
            {card.messages.map((lines, line) => (
              <ChannelMessage
                key={line}
                avatar={
                  <Skeleton kind={SKELETON_KIND.CIRCLE} width="var(--spacing-channel-avatar)" />
                }
                name={<Skeleton width={SKELETON_NAME} />}
                at={<Skeleton width={SKELETON_TIME} />}
              >
                {lines.map((width) => (
                  <Skeleton key={width} width={width} />
                ))}
              </ChannelMessage>
            ))}
          </FeedCardSkeleton>
        ))}
      </FeedCards>
    </SkeletonRegion>
  );
}

export function InboxFeedFrame({
  head,
  frameRef,
  streamRef,
  over,
  children,
}: {
  head: ReactNode;
  frameRef?: Ref<HTMLDivElement>;
  streamRef?: Ref<HTMLDivElement>;
  over?: ReactNode;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <div className="inbox-feed flex min-h-0 min-w-0 flex-1 flex-col" data-inbox-feed="">
      {head}
      <div ref={frameRef} className="inbox-feed-frame relative flex min-h-0 flex-1 flex-col">
        {over}
        <div ref={streamRef} className="inbox-feed-stream min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto flex min-h-full w-full max-w-page-measure flex-col px-list-inset pt-section-gap pb-list-inset">
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}

export function InboxFeedLoading({ head }: { head: ReactNode }): React.JSX.Element {
  return (
    <InboxFeedFrame head={head}>
      <InboxFeedSkeleton />
    </InboxFeedFrame>
  );
}
