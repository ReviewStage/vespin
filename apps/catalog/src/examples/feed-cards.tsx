/**
 * feed-cards.tsx -- an Inbox feed's cards, read and unread: a head naming where each entry stands as a pill that opens it, what it needs of the reader, its acts at the head's end, and its messages under it, the first naming its own sender, a fold of earlier replies at the words' column and the chat's amber New line.
 */

import { MANAGER_FACE_CHARACTER, MANAGER_FACE_COLOR } from "@repo/features/manager-face";
import {
  AVATAR_SIZE,
  Avatar,
  BUTTON_SIZE,
  ChannelMessage,
  FeedCard,
  FeedCardSkeleton,
  IconButton,
  NewMessagesRule,
  SKELETON_KIND,
  Skeleton,
  TEXT_BUTTON_TONE,
  Text,
  TextButton,
  TIME_LOOK,
  Time,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { MANAGER_FACE_SIZE, ManagerFace } from "@repo/ui/manager-face";
import type { Example } from "../example";
import { CatalogSection } from "../section";

/** Oct 14, 2026, 3:42 PM, on the viewer's own clock. */
const SENT_AT = new Date(2026, 9, 14, 15, 42).getTime();

const MANAGER_AVATAR = (
  <ManagerFace
    face={{ character: MANAGER_FACE_CHARACTER.GHOST, color: MANAGER_FACE_COLOR.PURPLE }}
    size={MANAGER_FACE_SIZE.MESSAGE}
  />
);

const ADA_AVATAR = <Avatar name="Ada Lovelace" size={AVATAR_SIZE.CARD} decorative />;

const RemindIcon = GLYPH.TIME;
const MarkReadIcon = GLYPH.DONE;

/** The card's acts: Remind me, and Mark as read where something is new. */
function Actions({ unread }: { unread: boolean }): React.JSX.Element {
  return (
    <>
      <IconButton
        icon={<RemindIcon />}
        label="Remind me"
        size={BUTTON_SIZE.COMPACT}
        onClick={() => {}}
      />
      {unread ? (
        <IconButton
          icon={<MarkReadIcon />}
          label="Mark as read"
          size={BUTTON_SIZE.COMPACT}
          onClick={() => {}}
        />
      ) : null}
    </>
  );
}

/** A card being read: its place's block over a message's sender, time, and two lines, in the card's own frame. */
function ReadCardSkeleton(): React.JSX.Element {
  return (
    <FeedCardSkeleton place="120px">
      <ChannelMessage
        avatar={<Skeleton kind={SKELETON_KIND.CIRCLE} width="var(--spacing-channel-avatar)" />}
        name={<Skeleton width="112px" />}
        at={<Skeleton width="40px" />}
      >
        <Skeleton width="92%" />
        <Skeleton width="64%" />
      </ChannelMessage>
    </FeedCardSkeleton>
  );
}

function FeedCards(): React.JSX.Element {
  return (
    <>
      <CatalogSection
        id="feed-card-unread"
        title="An unread card that needs the reader: its place's name as a pill in the emphasis weight, why it needs them after it in the attention ink, Remind me and Mark as read at the head's end, the earlier replies folded and the amber New line"
      >
        <div className="catalog-frame">
          <FeedCard
            place="Release manager"
            onOpenPlace={() => {}}
            unread
            need="Asked you"
            actions={<Actions unread />}
          >
            <ChannelMessage
              avatar={MANAGER_AVATAR}
              name="Release manager"
              at={<Time at={SENT_AT} look={TIME_LOOK.DAY} />}
            >
              <Text>
                Every check on the release branch passed. Cut the release tonight, or wait for the
                invitations fix to land first?
              </Text>
            </ChannelMessage>
            <div className="ps-channel-text text-caption">
              <TextButton tone={TEXT_BUTTON_TONE.ACCENT} onClick={() => {}}>
                12 earlier replies
              </TextButton>
            </div>
            <NewMessagesRule />
            <ChannelMessage
              avatar={ADA_AVATAR}
              name="Ada Lovelace"
              at={<Time at={SENT_AT} look={TIME_LOOK.DAY} />}
            >
              <Text>Wait for the fix; it lands within the hour.</Text>
            </ChannelMessage>
          </FeedCard>
        </div>
      </CatalogSection>
      <CatalogSection
        id="feed-card-read"
        title="A read card: its place's name as a pill in the muted ink, Remind me alone at the head's end"
      >
        <div className="catalog-frame">
          <FeedCard
            place="Expire invitations after a week"
            onOpenPlace={() => {}}
            actions={<Actions unread={false} />}
          >
            <ChannelMessage
              avatar={ADA_AVATAR}
              name="Ada Lovelace"
              at={<Time at={SENT_AT} look={TIME_LOOK.DAY} />}
            >
              <Text>Should an invitation expire after a week, or a month?</Text>
            </ChannelMessage>
            <div className="ps-channel-text text-caption">
              <TextButton tone={TEXT_BUTTON_TONE.ACCENT} onClick={() => {}}>
                Show fewer replies
              </TextButton>
            </div>
          </FeedCard>
        </div>
      </CatalogSection>
      <CatalogSection
        id="feed-card-faded"
        title="A card read since its list was laid: faded and kept in its place until the list is brought up to date, whole again under the pointer or focus"
      >
        <div className="catalog-frame">
          <FeedCard
            place="Move billing to the 1st"
            onOpenPlace={() => {}}
            faded
            actions={<Actions unread={false} />}
          >
            <ChannelMessage
              avatar={MANAGER_AVATAR}
              name="Release manager"
              at={<Time at={SENT_AT} look={TIME_LOOK.DAY} />}
            >
              <Text>Billing moved to the 1st. The first invoices go out next month.</Text>
            </ChannelMessage>
          </FeedCard>
        </div>
      </CatalogSection>
      <CatalogSection
        id="feed-card-fresh"
        title="A card two replies landed on since its list was laid: their count after why it needs the reader, and the New line over the first of them"
      >
        <div className="catalog-frame">
          <FeedCard
            place="Release manager"
            onOpenPlace={() => {}}
            unread
            need="Asked you"
            fresh={2}
            actions={<Actions unread />}
          >
            <ChannelMessage
              avatar={MANAGER_AVATAR}
              name="Release manager"
              at={<Time at={SENT_AT} look={TIME_LOOK.DAY} />}
            >
              <Text>Cut the release tonight, or wait for the invitations fix?</Text>
            </ChannelMessage>
            <NewMessagesRule />
            <ChannelMessage
              avatar={MANAGER_AVATAR}
              name="Release manager"
              at={<Time at={SENT_AT} look={TIME_LOOK.DAY} />}
            >
              <Text>The fix merged, and its checks pass.</Text>
            </ChannelMessage>
            <ChannelMessage
              avatar={MANAGER_AVATAR}
              name="Release manager"
              at={<Time at={SENT_AT} look={TIME_LOOK.DAY} />}
            >
              <Text>Holding the release for your word.</Text>
            </ChannelMessage>
          </FeedCard>
        </div>
      </CatalogSection>
      <CatalogSection
        id="feed-card-reminder"
        title="A card a reminder brought back: the clock, Reminder, and when it was for after its place in the attention ink, and the message it was set on tinted and marked with the same time"
      >
        <div className="catalog-frame">
          <FeedCard
            place="Expire invitations after a week"
            onOpenPlace={() => {}}
            unread
            need="Reminder"
            reminder={{ at: SENT_AT }}
            actions={<Actions unread />}
          >
            <ChannelMessage
              avatar={ADA_AVATAR}
              name="Ada Lovelace"
              at={<Time at={SENT_AT} look={TIME_LOOK.DAY} />}
              reminded
              remindedAt={SENT_AT}
            >
              <Text>Should an invitation expire after a week, or a month?</Text>
            </ChannelMessage>
          </FeedCard>
        </div>
      </CatalogSection>
      <CatalogSection id="feed-card-skeleton" title="Being read, in the card's own frame">
        <div className="catalog-frame">
          <ReadCardSkeleton />
        </div>
      </CatalogSection>
    </>
  );
}

export const FEED_CARDS_EXAMPLE: Example = {
  id: "feed-cards",
  title: "Feed cards",
  Render: FeedCards,
};
