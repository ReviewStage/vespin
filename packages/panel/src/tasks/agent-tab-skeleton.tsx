import { BOOT_WORDS } from "@repo/features/agent-boot-words";
import { readingWords } from "@repo/features/words";
import { ChannelMessage, ComposerFoot, SKELETON_KIND, Skeleton, SkeletonRegion } from "@repo/ui";
import { ConversationLead } from "@repo/ui/conversation";
import { PromptInputCard } from "../ai-elements/prompt-input.js";
import { BUTTON, ComposerCard, PLACEHOLDER } from "./agent-composer.js";
import { AgentTabFoot, AgentTabFrame } from "./agent-tab-frame.js";
import { ATTACH_FILES, AttachFilesButton } from "./attach-files-button.js";
import { ComposerFieldRoom, ComposerPlaceholder, UnloadedComposerField } from "./composer-field.js";
import { ComposerActions, ComposerAttach } from "./message-box.js";
import { WorkingLine } from "./working-time.js";

/**
 * agent-tab-skeleton.tsx -- an agent's tab in the shape it lands in, while its Start is under way or a Manager's chat is read.
 *
 * An agent's tab draws what the device kept of its agent and its
 * transcript at once (`AgentTab`), so no placeholder stands in for them.
 * A Start still under way has no agent yet, so its tab stands as this: its
 * log saying only that the agent is starting, at its top where the agent's
 * tab goes on saying how its machine boots (`AgentBootLine`), over the
 * composer, which stands as itself, held: its field asking for a follow up,
 * its + and its send as they land, and only the model's name, which the
 * agent alone knows, a block, so the composer lands without moving. A Manager's chat is a channel, not a
 * transcript, so until its messages are read it stands as a channel's last
 * runs, each drawn as the chat draws a message (`ChannelMessage`): a
 * picture's disc in the gutter, a name and a time over the lines, and a run
 * going on under its sender's with neither (`ManagerChatSkeleton`); a
 * thread beside it stands its message and a reply from its top
 * (`ManagerThreadSkeleton`).
 */

/**
 * A channel message as its skeleton stands it: how wide each of its lines
 * stands, and, where it opens its sender's run, how wide the sender's name
 * stands over them; one with no name goes on under the message before it.
 */
interface ChannelMessageSkeletonLines {
  readonly name?: string;
  readonly lines: readonly string[];
}

/** How wide a channel message's time stands beside its sender's name, as a day's time reads ("Today, 8:04 PM"). */
const CHANNEL_TIME_WIDTH = "88px";

/** A channel message's picture, the gutter's disc, as wide as the gutter the chat stands its faces in. */
const CHANNEL_AVATAR_WIDTH = "var(--spacing-channel-avatar)";

/**
 * A Manager's chat's last messages, the newest last: a person's ask, then
 * the Manager's answer, a second message going on under it, as the chat's
 * foot most often reads.
 */
const CHAT_MESSAGES: readonly ChannelMessageSkeletonLines[] = [
  { name: "112px", lines: ["58%"] },
  { name: "136px", lines: ["94%", "72%"] },
  { lines: ["44%"] },
];

/** A Manager's thread from its top: the message it answers, then a reply under it. */
const THREAD_MESSAGES: readonly ChannelMessageSkeletonLines[] = [
  { name: "136px", lines: ["92%", "64%"] },
  { name: "112px", lines: ["52%"] },
];

/** What the chat's placeholder says to a reader, and its thread's. */
const CHAT_LOADING_LABEL = {
  CHAT: readingWords("the messages"),
  THREAD: readingWords("the thread"),
} as const;

/** How wide the model's name stands in the composer until the agent says which it is. */
const MODEL_NAME_WIDTH = "96px";

/** Does nothing with files handed to the held composer's +, which takes no press. */
function takeNoFiles(): void {}

/** A channel's messages, each drawn as the chat draws one: opening a run under its sender's disc, name, and time, or going on under the one before. */
function ChannelMessagesSkeleton({
  messages,
}: {
  messages: readonly ChannelMessageSkeletonLines[];
}): React.JSX.Element {
  return (
    <div className="agent-log-skeleton manager-chat-skeleton">
      {messages.map(({ name, lines }, at) => (
        <ChannelMessage
          // Note that the messages are a fixed declaration, so each keeps its place in it.
          key={at}
          avatar={<Skeleton kind={SKELETON_KIND.CIRCLE} width={CHANNEL_AVATAR_WIDTH} />}
          name={<Skeleton width={name} />}
          at={<Skeleton width={CHANNEL_TIME_WIDTH} />}
          continues={name === undefined}
        >
          {lines.map((width) => (
            <Skeleton key={width} width={width} />
          ))}
        </ChannelMessage>
      ))}
    </div>
  );
}

/** A Manager's chat while its messages are read, which `label` names to a reader: its last messages, standing at its foot where the newest draw over the box. */
export function ManagerChatSkeleton({
  label = CHAT_LOADING_LABEL.CHAT,
}: {
  label?: string | undefined;
}): React.JSX.Element {
  return (
    <div className="agent-log-skeleton-wait">
      <SkeletonRegion label={label}>
        <ChannelMessagesSkeleton messages={CHAT_MESSAGES} />
      </SkeletonRegion>
    </div>
  );
}

/** A Manager's thread while its messages are read: the message it answers and a reply, standing from its top as a thread reads. */
export function ManagerThreadSkeleton(): React.JSX.Element {
  return (
    <div className="agent-log-skeleton-wait manager-thread-skeleton-wait">
      <SkeletonRegion label={CHAT_LOADING_LABEL.THREAD}>
        <ChannelMessagesSkeleton messages={THREAD_MESSAGES} />
      </SkeletonRegion>
    </div>
  );
}

/**
 * The composer's card in its own frame and size, drawn as the composer
 * itself, held and inert: its field unloaded and asking for a follow up as
 * the loaded one will, and its foot as the composer lays it, the + at the
 * left and the round send at the right, each taking no press, with a block
 * of the model's name beside the send. The icon presses between
 * the chip and Send are left out, as a narrow card folds them into its ⋯.
 */
function ComposerSkeleton(): React.JSX.Element {
  return (
    <ComposerCard inert>
      <PromptInputCard>
        <ComposerFieldRoom>
          <ComposerPlaceholder>{PLACEHOLDER.FOLLOW_UP}</ComposerPlaceholder>
          <UnloadedComposerField />
        </ComposerFieldRoom>
        <ComposerFoot
          tools={
            <ComposerAttach>
              <AttachFilesButton label={ATTACH_FILES} disabled onFiles={takeNoFiles} />
            </ComposerAttach>
          }
          actions={
            <ComposerActions>
              <Skeleton width={MODEL_NAME_WIDTH} />
            </ComposerActions>
          }
          send={{ label: BUTTON.SEND, empty: true }}
        />
      </PromptInputCard>
    </ComposerCard>
  );
}

/**
 * The log of an agent whose Start is still under way: no transcript, only
 * the working line at its top, uncounted, in the words the agent's tab says
 * while it cannot yet name where the machine boots.
 */
function StartingLog(): React.JSX.Element {
  return (
    <ConversationLead>
      <WorkingLine startedAt={undefined} words={BOOT_WORDS.STARTING} />
    </ConversationLead>
  );
}

/**
 * A whole agent's tab before it can be drawn: while the agent's Start is
 * still under way, the log saying it starts, over the composer; a
 * Manager's (`chat`) its chat's last messages, which `label` names to a
 * reader, over the composer.
 */
export function AgentTabSkeleton({
  label,
  chat = false,
}: {
  label?: string | undefined;
  chat?: boolean;
}): React.JSX.Element {
  const log = chat ? <ManagerChatSkeleton label={label} /> : <StartingLog />;

  return (
    <AgentTabFrame>
      {log}
      <AgentTabFoot>
        <ComposerSkeleton />
      </AgentTabFoot>
    </AgentTabFrame>
  );
}
