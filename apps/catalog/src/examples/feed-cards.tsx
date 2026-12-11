import { EDIT_HISTORY_READ } from "@repo/features/manager-chat-view";
import { MANAGER_FACE_CHARACTER, MANAGER_FACE_COLOR } from "@repo/features/manager-face";
import { TASK_STATUS } from "@repo/features/task-wire";
import {
  AVATAR_SIZE,
  Avatar,
  BUTTON_SIZE,
  ChannelMessage,
  FeedCard,
  FeedCardSkeleton,
  IconButton,
  LATER_MARK,
  NewMessagesRule,
  SKELETON_KIND,
  Skeleton,
  SlackThreadMark,
  StandingMark,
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
        id="feed-card-fresh"
        title="A card two replies landed on since its list was laid: the New line over the first of them"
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
        id="feed-card-slack"
        title="A Manager's thread that is also in Slack: the Slack chip after its title, opening the Slack thread"
      >
        <div className="catalog-frame">
          <FeedCard
            place="Release manager"
            title="Cut the release?"
            onOpenPlace={() => {}}
            unread
            need="Asked you"
            mark={<SlackThreadMark href="https://slack.com/archives/C0123/p1700000000000100" />}
            actions={<Actions unread />}
          >
            <ChannelMessage
              avatar={MANAGER_AVATAR}
              name="Release manager"
              at={<Time at={SENT_AT} look={TIME_LOOK.DAY} />}
            >
              <Text>Cut the release tonight, or wait for the invitations fix?</Text>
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
              later={{ standing: LATER_MARK.DUE, at: SENT_AT }}
            >
              <Text>Should an invitation expire after a week, or a month?</Text>
            </ChannelMessage>
          </FeedCard>
        </div>
      </CatalogSection>
      <CatalogSection
        id="feed-card-standing"
        title="An open card's standing as the task status ring at the head's start, pressed to resolve it; one waiting on someone else as the half ring"
      >
        <div className="catalog-frame flex flex-col gap-block-gap">
          <FeedCard
            place="Release manager"
            onOpenPlace={() => {}}
            need="Asked you"
            standing={{
              status: TASK_STATUS.TODO,
              label: "Resolve",
              press: { onPress: () => {} },
            }}
          >
            <ChannelMessage
              avatar={MANAGER_AVATAR}
              name="Release manager"
              at={<Time at={SENT_AT} look={TIME_LOOK.DAY} />}
            >
              <Text>Cut the release tonight, or wait for the invitations fix?</Text>
            </ChannelMessage>
          </FeedCard>
          <FeedCard
            place="Expire invitations after a week"
            onOpenPlace={() => {}}
            standing={{
              status: TASK_STATUS.IN_PROGRESS,
              label: "Resolve",
              press: { onPress: () => {} },
            }}
          >
            <ChannelMessage
              avatar={ADA_AVATAR}
              name="Ada Lovelace"
              at={<Time at={SENT_AT} look={TIME_LOOK.DAY} />}
            >
              <Text>Should an invitation expire after a week, or a month?</Text>
            </ChannelMessage>
          </FeedCard>
        </div>
      </CatalogSection>
      <CatalogSection
        id="feed-card-standing-alone"
        title="The standing ring alone, as a Manager thread pane's header draws it: open to resolve, waiting on someone else, and settled"
      >
        <div className="catalog-frame flex items-center gap-block-gap">
          <StandingMark
            standing={{ status: TASK_STATUS.TODO, label: "Resolve", press: { onPress: () => {} } }}
          />
          <StandingMark
            standing={{
              status: TASK_STATUS.IN_PROGRESS,
              label: "Mark done",
              press: { onPress: () => {} },
            }}
          />
          <StandingMark
            standing={{ status: TASK_STATUS.DONE, label: "Answered", settled: "Answered" }}
          />
        </div>
      </CatalogSection>
      <CatalogSection
        id="feed-card-handled"
        title="A handled card folded to its head: the done mark, how it settled after the place, and the chevron that shows the thread, its head as tall as the open card's beneath; a withdrawn one with the canceled mark"
      >
        <div className="catalog-frame flex flex-col gap-block-gap">
          <FeedCard
            place="Release manager"
            onOpenPlace={() => {}}
            standing={{ status: TASK_STATUS.DONE, label: "Answered", settled: "Answered" }}
            fold={{ open: false, onToggle: () => {} }}
          >
            <Text>Cut the release tonight.</Text>
          </FeedCard>
          <FeedCard
            place="Ledger rounding"
            onOpenPlace={() => {}}
            standing={{ status: TASK_STATUS.CANCELED, label: "Withdrawn", settled: "Withdrawn" }}
            fold={{ open: false, onToggle: () => {} }}
          >
            <Text>Round half to even?</Text>
          </FeedCard>
          <FeedCard
            place="Expire invitations after a week"
            onOpenPlace={() => {}}
            need="Asked you"
            standing={{
              status: TASK_STATUS.TODO,
              label: "Resolve",
              press: { onPress: () => {} },
            }}
          >
            <ChannelMessage
              avatar={ADA_AVATAR}
              name="Ada Lovelace"
              at={<Time at={SENT_AT} look={TIME_LOOK.DAY} />}
            >
              <Text>Should an invitation expire after a week, or a month?</Text>
            </ChannelMessage>
          </FeedCard>
        </div>
      </CatalogSection>
      <CatalogSection
        id="feed-card-edited"
        title="An edited message: its (edited) mark lists every version, newest first, and a version opens its word diff against the one before it"
      >
        <div className="catalog-frame">
          <FeedCard
            place="Release manager"
            onOpenPlace={() => {}}
            actions={<Actions unread={false} />}
          >
            <ChannelMessage
              avatar={ADA_AVATAR}
              name="Ada Lovelace"
              at={<Time at={SENT_AT} look={TIME_LOOK.DAY} />}
              edited
              history={{
                by: "Ada Lovelace",
                current: {
                  text: "Wait for the fix; it lands tonight, then ship.",
                  writtenAt: SENT_AT + 120_000,
                },
                onOpen: () => {},
                read: {
                  state: EDIT_HISTORY_READ.READ,
                  versions: [
                    { text: "Wait for the fix; it lands tonight.", writtenAt: SENT_AT + 60_000 },
                    { text: "Wait for the fix.", writtenAt: SENT_AT },
                  ],
                },
              }}
            >
              <Text>Wait for the fix; it lands within the hour.</Text>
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
