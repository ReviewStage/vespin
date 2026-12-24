import { SETTLED_SAID } from "@repo/features/inbox-list-model";
import { MANAGER_FACE_CHARACTER, MANAGER_FACE_COLOR } from "@repo/features/manager-face";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import {
  AVATAR_SIZE,
  Avatar,
  CHAT_RUN,
  CHAT_SIDE,
  ChannelMessage,
  ChatAside,
  ChatBubble,
  CopyMessageButton,
  chatRunOf,
  HarnessMark,
  HeldMessageAction,
  INLINE_REF_LOOK,
  InlineRef,
  LATER_MARK,
  LaterMarkShown,
  MESSAGE_LINE_ALIGN,
  MESSAGE_LINE_INSET,
  MessageActionButton,
  MessageActions,
  MessageFailedMark,
  MessageFrame,
  MessageHead,
  MessageLine,
  MessageNotSent,
  MetaReason,
  MetaReasonWords,
  MoreMessageActionsButton,
  NewMessagesRule,
  REMINDER_MARK_TONE,
  ReminderDue,
  ReminderGlyph,
  ReminderMark,
  RetryIcon,
  SlackThreadMark,
  STATUS_TONE,
  SUBJECT_FIT,
  SubjectLine,
  TEXT_BUTTON_TONE,
  TEXT_TONE,
  TEXT_VARIANT,
  TerminalIcon,
  Text,
  TextButton,
  ThreadReplies,
  ThreadRule,
  ThumbGlyph,
  TIME_LOOK,
  Time,
  ViaMark,
} from "@repo/ui";
import { MANAGER_FACE_SIZE, ManagerFace } from "@repo/ui/manager-face";
import { CATALOG_FAILURE } from "../catalog-failure";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const MANAGER_AVATAR = (
  <ManagerFace
    face={{ character: MANAGER_FACE_CHARACTER.GHOST, color: MANAGER_FACE_COLOR.PURPLE }}
    size={MANAGER_FACE_SIZE.MESSAGE}
  />
);

const SENT_AT = new Date(2026, 9, 14, 15, 42).getTime();

const DAY_MS = 24 * 60 * 60 * 1000;

const ADA = (
  <InlineRef
    look={INLINE_REF_LOOK.WASH}
    glyph={<Avatar name="Ada Lovelace" size={AVATAR_SIZE.INLINE} decorative />}
    label="Ada Lovelace"
    onPress={() => {}}
  />
);

const ADA_CHIP = (
  <InlineRef
    look={INLINE_REF_LOOK.PILL}
    glyph={<Avatar name="Ada Lovelace" size={AVATAR_SIZE.INLINE} decorative />}
    label="Ada Lovelace"
    onPress={() => {}}
  />
);

const RUN = ["Merged this morning.", "It's behind the Invites flag.", "Turning it on Monday."];

const COPY = (
  <MessageActions>
    <HeldMessageAction>
      <CopyMessageButton text="Rerunning the spec on WebKit." copy={() => Promise.resolve()} />
    </HeldMessageAction>
    <HeldMessageAction>
      <MessageActionButton label="Thumbs up" pressed onClick={() => {}}>
        <ThumbGlyph />
      </MessageActionButton>
    </HeldMessageAction>
    <HeldMessageAction>
      <MessageActionButton label="Thumbs down" onClick={() => {}}>
        <ThumbGlyph down />
      </MessageActionButton>
    </HeldMessageAction>
    <HeldMessageAction>
      <MoreMessageActionsButton thing="Message" onClick={() => {}} />
    </HeldMessageAction>
  </MessageActions>
);

function Messages(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="message-sent" title="A sent message's line, at the column's right">
        <div className="catalog-frame">
          <MessageFrame revealActionsOnTap>
            <Text>Rerunning the spec on WebKit.</Text>
            <MessageLine sender="Dean" at={SENT_AT} actions={COPY} />
          </MessageFrame>
        </div>
      </CatalogSection>
      <CatalogSection id="message-received" title="A received message's line, at the column's left">
        <div className="catalog-frame">
          <MessageFrame revealActionsOnTap>
            <Text>Which browser is it failing on?</Text>
            <MessageLine
              align={MESSAGE_LINE_ALIGN.START}
              sender="Ada"
              at={SENT_AT}
              actions={COPY}
            />
          </MessageFrame>
        </div>
      </CatalogSection>
      <CatalogSection
        id="message-head"
        title="A received message names its sender over it, the time and actions under it"
      >
        <div className="catalog-frame">
          <MessageFrame revealActionsOnTap>
            <MessageHead sender="Ada" />
            <Text>Which browser is it failing on?</Text>
            <MessageLine align={MESSAGE_LINE_ALIGN.START} at={SENT_AT} actions={COPY} />
          </MessageFrame>
        </div>
      </CatalogSection>
      <CatalogSection
        id="message-head-thread"
        title="A received thread line names its sender, then what they did on the thread"
      >
        <div className="catalog-frame">
          <MessageFrame revealActionsOnTap>
            <MessageHead sender={ADA}>
              <SubjectLine lead="answered" fit={SUBJECT_FIT.OWN}>
                <InlineRef
                  look={INLINE_REF_LOOK.PILL}
                  label="Expire an invitation after a week?"
                  onPress={() => {}}
                />
              </SubjectLine>
            </MessageHead>
            <Text>Yes, a week.</Text>
            <MessageLine align={MESSAGE_LINE_ALIGN.START} at={SENT_AT} actions={COPY} />
          </MessageFrame>
        </div>
      </CatalogSection>
      <CatalogSection
        id="message-via"
        title="A member's message an outside app sent names the app beside them, and their own line leads its time with it"
      >
        <div className="catalog-frame">
          <ChannelMessage
            avatar={<Avatar name="Ada Lovelace" size={AVATAR_SIZE.CARD} decorative />}
            name="Ada Lovelace"
            via={
              <ViaMark
                app="Claude Code"
                mark={<HarnessMark provider={MODEL_PROVIDER.ANTHROPIC} />}
              />
            }
            at={<Time at={SENT_AT} look={TIME_LOOK.DAY} />}
          >
            <Text>Merged the fix for the invite expiry.</Text>
          </ChannelMessage>
          <MessageFrame revealActionsOnTap>
            <Text>Rebase on main and fix the lint errors.</Text>
            <MessageLine sender={<ViaMark app="CLI" mark={<TerminalIcon />} />} at={SENT_AT} />
          </MessageFrame>
        </div>
      </CatalogSection>
      <CatalogSection
        id="message-flush"
        title="An agent's turn, its words on no bubble, leads its line flush with them"
      >
        <div className="catalog-frame">
          <MessageFrame revealActionsOnTap>
            <Text>The spec passes on WebKit now.</Text>
            <MessageLine
              align={MESSAGE_LINE_ALIGN.START}
              inset={MESSAGE_LINE_INSET.FLUSH}
              sender="Worked for 2m 29s · Today, 3:42 PM"
              actions={COPY}
            />
          </MessageFrame>
        </div>
      </CatalogSection>
      <CatalogSection
        id="message-not-delivered"
        title="A sent message that did not go: the red alert beside it, its menu saying why, and Not delivered leading its time"
      >
        <div className="catalog-frame">
          <MessageFrame revealActionsOnTap>
            <div className="flex items-center justify-end gap-tight-gap">
              <Text>Rebase on main and fix the lint errors.</Text>
              <MessageFailedMark
                label="Not delivered"
                reason="No answer came back."
                groups={[[{ label: "Try again", icon: <RetryIcon />, onSelect: () => {} }]]}
                failure={CATALOG_FAILURE}
              />
            </div>
            <MessageLine status="Not delivered" at={SENT_AT} />
          </MessageFrame>
        </div>
      </CatalogSection>
      <CatalogSection id="message-own" title="The reader's own line names no one">
        <div className="catalog-frame">
          <MessageFrame revealActionsOnTap>
            <Text>Looks good, merging.</Text>
            <MessageLine at={SENT_AT} actions={COPY} />
          </MessageFrame>
        </div>
      </CatalogSection>
      <CatalogSection
        id="chat-bubbles"
        title="A chat's bubbles: the reader's at the right, the other side's at the left under its name and beside its face, what stands with a message outside its bubble at the bubble's inset, one sender's run close, its corners tightened, one time under its last"
      >
        <div className="catalog-frame">
          <div className="flex flex-col gap-ui-4">
            <MessageFrame revealActionsOnTap className="ml-auto flex flex-col items-end">
              <ChatBubble side={CHAT_SIDE.SENT} run={CHAT_RUN.ALONE} beside={COPY}>
                <Text>Is the invite flow out?</Text>
              </ChatBubble>
              <MessageLine at={SENT_AT} />
            </MessageFrame>
            {RUN.map((words, index) => (
              <MessageFrame
                key={words}
                revealActionsOnTap
                className="mr-auto flex flex-col items-start"
              >
                {index === 0 ? (
                  <MessageHead inset={MESSAGE_LINE_INSET.AVATAR} sender="Iris" />
                ) : null}
                {index === 0 ? (
                  <ChatAside inset={MESSAGE_LINE_INSET.AVATAR}>
                    <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
                      Read the invitations task, then checked its pull request.
                    </Text>
                  </ChatAside>
                ) : null}
                <ChatBubble
                  side={CHAT_SIDE.RECEIVED}
                  run={chatRunOf(index === 0, index === RUN.length - 1)}
                  avatar={MANAGER_AVATAR}
                  beside={COPY}
                >
                  <Text>{words}</Text>
                </ChatBubble>
                {index === RUN.length - 1 ? (
                  <MessageLine
                    align={MESSAGE_LINE_ALIGN.START}
                    inset={MESSAGE_LINE_INSET.AVATAR}
                    at={SENT_AT}
                  />
                ) : null}
              </MessageFrame>
            ))}
          </div>
        </div>
      </CatalogSection>
      <CatalogSection
        id="message-channel"
        title="A channel: rows under their sender, a thread's replies under its message, and New over the first message after the reader's mark"
      >
        <div className="catalog-frame">
          <ChannelMessage
            avatar={MANAGER_AVATAR}
            name="Iris"
            at={<Time at={SENT_AT} look={TIME_LOOK.DAY} />}
            actions={
              <CopyMessageButton
                text="Rerunning the spec on WebKit."
                copy={() => Promise.resolve()}
              />
            }
            under={
              <ThreadReplies
                count={1}
                faces={[
                  <Avatar key="ada" name="Ada Lovelace" size={AVATAR_SIZE.INLINE} decorative />,
                ]}
                open
                onOpen={() => {}}
              />
            }
          >
            <Text>Wanna do standup now?</Text>
          </ChannelMessage>
          <ChannelMessage
            avatar={MANAGER_AVATAR}
            name="Iris"
            at={<Time at={SENT_AT} look={TIME_LOOK.DAY} />}
            pinned="Pinned by"
            pinnedBy={ADA_CHIP}
          >
            <Text>Standup moves to 10:30 on Fridays.</Text>
          </ChannelMessage>
          <ChannelMessage
            avatar={MANAGER_AVATAR}
            name="Iris"
            at={<Time at={SENT_AT} look={TIME_LOOK.DAY} />}
            open
          >
            <Text>The thread on this one is open in the side panel.</Text>
          </ChannelMessage>
          <NewMessagesRule />
          {RUN.map((words, index) => (
            <ChannelMessage
              key={words}
              avatar={<Avatar name="Ada Lovelace" size={AVATAR_SIZE.CARD} decorative />}
              name="Ada Lovelace"
              at={<Time at={SENT_AT} look={TIME_LOOK.DAY} />}
              sentAt={SENT_AT}
              continues={index > 0}
            >
              <Text>{words}</Text>
            </ChannelMessage>
          ))}
        </div>
      </CatalogSection>
      <CatalogSection
        id="channel-message-reminded"
        title="A channel's message the reader put in Later: Later after its time when set aside; Later: and when, while its time is upcoming; once due, the attention tint and Later with its remove; and the clock alone in the gutter where it continues its sender's run, so it adds no line"
      >
        <div className="catalog-frame">
          <ChannelMessage
            avatar={<Avatar name="Ada Lovelace" size={AVATAR_SIZE.CARD} decorative />}
            name="Ada Lovelace"
            at={<Time at={SENT_AT} look={TIME_LOOK.DAY} />}
            later={{ standing: LATER_MARK.SET_ASIDE }}
          >
            <Text>Here's the invitation copy for review.</Text>
          </ChannelMessage>
          <ChannelMessage
            avatar={<Avatar name="Ada Lovelace" size={AVATAR_SIZE.CARD} decorative />}
            name="Ada Lovelace"
            at={<Time at={SENT_AT} look={TIME_LOOK.DAY} />}
            later={{ standing: LATER_MARK.UPCOMING, at: SENT_AT + DAY_MS }}
          >
            <Text>Can you check the expiry before Friday?</Text>
          </ChannelMessage>
          <ChannelMessage
            avatar={MANAGER_AVATAR}
            name="Iris"
            at={<Time at={SENT_AT} look={TIME_LOOK.DAY} />}
            later={{ standing: LATER_MARK.DUE, at: SENT_AT }}
          >
            <Text>The release notes are drafted; want me to cut the tag tomorrow?</Text>
          </ChannelMessage>
          <ChannelMessage
            avatar={MANAGER_AVATAR}
            name="Iris"
            at={<Time at={SENT_AT} look={TIME_LOOK.DAY} />}
            continues
            later={{ standing: LATER_MARK.DUE, at: SENT_AT }}
          >
            <Text>Or I can wait for the changelog.</Text>
          </ChannelMessage>
          <ChannelMessage
            avatar={<Avatar name="Ada Lovelace" size={AVATAR_SIZE.CARD} decorative />}
            name="Ada Lovelace"
            at={<Time at={SENT_AT} look={TIME_LOOK.DAY} />}
          >
            <Text>Let me look at the changelog first.</Text>
          </ChannelMessage>
        </div>
      </CatalogSection>
      <CatalogSection
        id="channel-message-settled"
        title="A resolve, a withdraw, and a replace as their writer's line: what they did muted after the name, the note under it, and never a run's continuation; a bare resolve, one with a note, and a replaced ask"
      >
        <div className="catalog-frame">
          <ChannelMessage
            avatar={MANAGER_AVATAR}
            name="Iris"
            at={<Time at={SENT_AT} look={TIME_LOOK.DAY} />}
          >
            <Text>Should I cut the tag tonight?</Text>
          </ChannelMessage>
          <ChannelMessage
            avatar={MANAGER_AVATAR}
            name="Iris"
            at={<Time at={SENT_AT} look={TIME_LOOK.DAY} />}
            settled={SETTLED_SAID.WITHDREW}
            continues
          >
            <Text>The changelog landed on its own, so the tag can wait.</Text>
          </ChannelMessage>
          <ChannelMessage
            avatar={<Avatar name="Ada Lovelace" size={AVATAR_SIZE.CARD} decorative />}
            name="Ada Lovelace"
            at={<Time at={SENT_AT} look={TIME_LOOK.DAY} />}
            settled={SETTLED_SAID.RESOLVED}
          >
            {null}
          </ChannelMessage>
          <ChannelMessage
            avatar={<Avatar name="Grace Hopper" size={AVATAR_SIZE.CARD} decorative />}
            name="Grace Hopper"
            at={<Time at={SENT_AT} look={TIME_LOOK.DAY} />}
            settled={SETTLED_SAID.RESOLVED}
          >
            <Text>Covered in standup; no tag this week.</Text>
          </ChannelMessage>
          <ChannelMessage
            avatar={MANAGER_AVATAR}
            name="Iris"
            at={<Time at={SENT_AT} look={TIME_LOOK.DAY} />}
            settled={SETTLED_SAID.REPLACED_BY_QUESTION}
          >
            {null}
          </ChannelMessage>
        </div>
      </CatalogSection>
      <CatalogSection
        id="reminder-mark"
        title="A reminder as every surface says it: the clock alone in a run's gutter; the mark after a message's time, muted; at a card's head, in the attention ink; without a known time; the Later mark set aside, upcoming, and due with its remove; and the Inbox row's time it comes back at, in the accent's ink"
      >
        <div className="catalog-frame catalog-stack">
          <ReminderGlyph />
          <ReminderMark at={SENT_AT} />
          <ReminderMark at={SENT_AT} tone={REMINDER_MARK_TONE.ATTENTION} />
          <ReminderMark />
          <LaterMarkShown mark={{ standing: LATER_MARK.SET_ASIDE }} />
          <LaterMarkShown mark={{ standing: LATER_MARK.UPCOMING, at: SENT_AT + DAY_MS }} />
          <LaterMarkShown
            mark={{ standing: LATER_MARK.DUE, at: SENT_AT, onRemove: () => undefined }}
          />
          <ReminderDue at={SENT_AT} />
        </div>
      </CatalogSection>
      <CatalogSection
        id="channel-message-not-sent"
        title="A channel's message that did not go: its words faded, and under them Not sent, why, and Try again and Delete in words"
      >
        <div className="catalog-frame">
          <ChannelMessage
            avatar={<Avatar name="Ada Lovelace" size={AVATAR_SIZE.CARD} decorative />}
            name="Ada Lovelace"
            at={<Time at={SENT_AT} look={TIME_LOOK.DAY} />}
            faded
            under={
              <MessageNotSent
                label="Not sent"
                reason="No answer came back."
                acts={[
                  { label: "Try again", onPress: () => {} },
                  { label: "Delete", onPress: () => {} },
                ]}
                failure={CATALOG_FAILURE}
              />
            }
          >
            <Text>Let's put the Inbox feed on a card like the rest of our pages.</Text>
          </ChannelMessage>
        </div>
      </CatalogSection>
      <CatalogSection
        id="message-thread"
        title="A thread, as its side panel tab draws it: the message it answers, then its replies under a rule that counts them"
      >
        <div className="catalog-frame">
          <ChannelMessage
            avatar={MANAGER_AVATAR}
            name="Iris"
            at={<Time at={SENT_AT} look={TIME_LOOK.DAY} />}
          >
            <Text>Wanna do standup now?</Text>
          </ChannelMessage>
          <ThreadRule count={1} />
          <ChannelMessage
            avatar={<Avatar name="Ada Lovelace" size={AVATAR_SIZE.CARD} decorative />}
            name="Ada Lovelace"
            at={<Time at={SENT_AT} look={TIME_LOOK.DAY} />}
          >
            <Text>Give me five minutes.</Text>
          </ChannelMessage>
        </div>
      </CatalogSection>
      <CatalogSection
        id="message-thread-labels"
        title="A fold of earlier replies at the message's words, and a thread's rule in words of its own"
      >
        <div className="catalog-frame">
          <ChannelMessage
            avatar={MANAGER_AVATAR}
            name="Iris"
            at={<Time at={SENT_AT} look={TIME_LOOK.DAY} />}
          >
            <Text>Wanna do standup now?</Text>
          </ChannelMessage>
          <div className="ps-channel-text text-caption">
            <TextButton tone={TEXT_BUTTON_TONE.ACCENT} onClick={() => {}}>
              12 earlier replies
            </TextButton>
          </div>
          <ThreadRule count={12} label="Show fewer replies" />
        </div>
      </CatalogSection>
      <CatalogSection
        id="message-thread-asks"
        title="Slack's thread bar, and why a thread needs the reader inside it and after its rule, a MetaReason: Needs you, Mentioned you, or Reminder in the attention ink, and where its ask stands, muted, once it waits on someone else or was answered; a root asking before anyone answered says its reason alone"
      >
        <div className="catalog-frame">
          <ThreadReplies
            count={2}
            faces={[]}
            mark={{ words: "Needs you", tone: STATUS_TONE.ATTENTION }}
            onOpen={() => {}}
          />
          <ThreadReplies
            count={0}
            faces={[]}
            mark={{ words: "Needs you", tone: STATUS_TONE.ATTENTION }}
            onOpen={() => {}}
          />
          <ThreadReplies
            count={4}
            faces={[]}
            mark={{ words: "Mentioned you", tone: STATUS_TONE.ATTENTION }}
            onOpen={() => {}}
          />
          <ThreadReplies
            count={3}
            faces={[
              <Avatar key="ada" name="Ada Lovelace" size={AVATAR_SIZE.INLINE} decorative />,
              <Avatar key="grace" name="Grace Hopper" size={AVATAR_SIZE.INLINE} decorative />,
              <Avatar key="alan" name="Alan Turing" size={AVATAR_SIZE.INLINE} decorative />,
            ]}
            mark={{ words: "Waiting on Alexandria Montgomery", tone: STATUS_TONE.NEUTRAL }}
            onOpen={() => {}}
          />
          <ThreadRule count={3} mark={{ words: "Answered", tone: STATUS_TONE.NEUTRAL }} />
          <MetaReason reason={{ words: "Reminder", tone: STATUS_TONE.ATTENTION }} />
          <MetaReasonWords reason={{ words: "Needs you", tone: STATUS_TONE.ATTENTION }} />
        </div>
      </CatalogSection>
      <CatalogSection
        id="message-thread-unread"
        title="A thread with a reply the reader hasn't read says Unread beside its count, before any ask's reason, and drops it while the thread is open"
      >
        <div className="catalog-frame">
          <ThreadReplies
            count={1}
            faces={[<Avatar key="ada" name="Ada Lovelace" size={AVATAR_SIZE.INLINE} decorative />]}
            unread
            onOpen={() => {}}
          />
          <ThreadReplies
            count={2}
            faces={[<Avatar key="ada" name="Ada Lovelace" size={AVATAR_SIZE.INLINE} decorative />]}
            onOpen={() => {}}
          />
          <ThreadReplies
            count={2}
            faces={[<Avatar key="ada" name="Ada Lovelace" size={AVATAR_SIZE.INLINE} decorative />]}
            unread
            mark={{ words: "Needs you", tone: STATUS_TONE.ATTENTION }}
            onOpen={() => {}}
          />
          <ThreadReplies
            count={3}
            faces={[<Avatar key="ada" name="Ada Lovelace" size={AVATAR_SIZE.INLINE} decorative />]}
            unread
            mark={{ words: "Answered", tone: STATUS_TONE.NEUTRAL }}
            onOpen={() => {}}
          />
          <ThreadReplies
            count={1}
            faces={[<Avatar key="ada" name="Ada Lovelace" size={AVATAR_SIZE.INLINE} decorative />]}
            unread
            open
            onOpen={() => {}}
          />
        </div>
      </CatalogSection>
      <CatalogSection
        id="message-slack-thread"
        title="A thread a Slack thread mirrors: Slack's mark in its root's header, the same Slack chip beside the time of a reply written in Slack, and none on one written here"
      >
        <div className="catalog-frame">
          <ChannelMessage
            avatar={MANAGER_AVATAR}
            name="Release manager"
            at={<Time at={SENT_AT} look={TIME_LOOK.DAY} />}
            mark={<SlackThreadMark href="https://slack.com/archives/C0FIXTURE/p1760000000000100" />}
            under={
              <>
                <ThreadReplies
                  count={2}
                  faces={[
                    <Avatar key="ada" name="Ada Lovelace" size={AVATAR_SIZE.INLINE} decorative />,
                  ]}
                  onOpen={() => {}}
                />
              </>
            }
          >
            <Text>The 0.25 release is cut. Anyone see a blocker before I tag it?</Text>
          </ChannelMessage>
          <ChannelMessage
            avatar={<Avatar name="Ada Lovelace" size={AVATAR_SIZE.CARD} decorative />}
            name="Ada Lovelace"
            at={<Time at={SENT_AT} look={TIME_LOOK.DAY} />}
            mark={<SlackThreadMark />}
          >
            <Text>None from me, ship it.</Text>
          </ChannelMessage>
          <ChannelMessage
            avatar={<Avatar name="Grace Hopper" size={AVATAR_SIZE.CARD} decorative />}
            name="Grace Hopper"
            at={<Time at={SENT_AT} look={TIME_LOOK.DAY} />}
          >
            <Text>Same here.</Text>
          </ChannelMessage>
        </div>
      </CatalogSection>
    </>
  );
}

export const MESSAGES_EXAMPLE: Example = {
  id: "messages",
  title: "Messages",
  Render: Messages,
};
