import { BOOT_WORDS } from "@repo/features/agent-boot-words";
import { SURFACE_KIND } from "@repo/features/surface-open";
import { loadingWords } from "@repo/features/words";
import { ComposerFoot, SKELETON_KIND, Skeleton, SkeletonRegion } from "@repo/ui";
import { ConversationLead } from "@repo/ui/conversation";
import { TAB_WORDS } from "@repo/ui/tab-strip-model";
import { PromptInputCard } from "../ai-elements/prompt-input.js";
import { PlaceholderScope } from "../placeholder-scope.js";
import { usePhoneRoom } from "../stage-room.js";
import { BUTTON, ComposerCard, PLACEHOLDER } from "./agent-composer.js";
import { AgentTabFoot, AgentTabFrame } from "./agent-tab-frame.js";
import { ATTACH_FILES, AttachFilesButton } from "./attach-files-button.js";
import { ChannelMessage } from "./channel-message.js";
import { ComposerFieldRoom, ComposerPlaceholder, UnloadedComposerField } from "./composer-field.js";
import { ComposerActions, ComposerAttach } from "./message-box.js";
import { WorkingLine } from "./working-time.js";

const TRANSCRIPT_SURFACES = [SURFACE_KIND.TRANSCRIPT] as const;

const CHAT_SURFACES = [SURFACE_KIND.CHAT] as const;

interface ChannelMessageSkeletonLines {
  readonly name?: string;
  readonly lines: readonly string[];
}

const CHANNEL_TIME_WIDTH = "88px";

const CHANNEL_AVATAR_WIDTH = "var(--spacing-channel-avatar)";

const CHAT_MESSAGES: readonly ChannelMessageSkeletonLines[] = [
  { name: "112px", lines: ["58%"] },
  { name: "136px", lines: ["94%", "72%"] },
  { lines: ["44%"] },
];

const THREAD_MESSAGES: readonly ChannelMessageSkeletonLines[] = [
  { name: "136px", lines: ["92%", "64%"] },
  { name: "112px", lines: ["52%"] },
];

const CHAT_LOADING_LABEL = {
  CHAT: loadingWords("the messages"),
  THREAD: loadingWords("the thread"),
} as const;

const MODEL_NAME_WIDTH = "96px";

function takeNoFiles(): void {}

function ChannelMessagesSkeleton({
  messages,
}: {
  messages: readonly ChannelMessageSkeletonLines[];
}): React.JSX.Element {
  return (
    <div className="agent-log-skeleton manager-chat-skeleton">
      {messages.map(({ name, lines }, at) => (
        <ChannelMessage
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

export function ManagerThreadSkeleton(): React.JSX.Element {
  return (
    <div className="agent-log-skeleton-wait manager-thread-skeleton-wait">
      <SkeletonRegion label={CHAT_LOADING_LABEL.THREAD}>
        <ChannelMessagesSkeleton messages={THREAD_MESSAGES} />
      </SkeletonRegion>
    </div>
  );
}

function ComposerSkeleton(): React.JSX.Element {
  const phone = usePhoneRoom();

  return (
    <ComposerCard inert>
      <PromptInputCard pill={phone}>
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
            phone ? undefined : (
              <ComposerActions>
                <Skeleton width={MODEL_NAME_WIDTH} />
              </ComposerActions>
            )
          }
          send={{ label: BUTTON.SEND, empty: true }}
        />
      </PromptInputCard>
    </ComposerCard>
  );
}

function StartingLog(): React.JSX.Element {
  return (
    <ConversationLead>
      <WorkingLine startedAt={undefined} words={BOOT_WORDS.STARTING} />
    </ConversationLead>
  );
}

export function AgentTabSkeleton({
  label,
  chat = false,
  reading = false,
}: {
  label?: string | undefined;
  chat?: boolean;
  reading?: boolean;
}): React.JSX.Element {
  const log = chat ? <ManagerChatSkeleton label={label} /> : reading ? null : <StartingLog />;

  return (
    <PlaceholderScope surfaces={chat ? CHAT_SURFACES : TRANSCRIPT_SURFACES}>
      <AgentTabFrame>
        {log}
        <AgentTabFoot>
          <ComposerSkeleton />
        </AgentTabFoot>
      </AgentTabFrame>
    </PlaceholderScope>
  );
}

export function ManagerThreadTabSkeleton(): React.JSX.Element {
  return (
    <AgentTabFrame label={TAB_WORDS.THREAD}>
      <ManagerThreadSkeleton />
      <AgentTabFoot>
        <ComposerSkeleton />
      </AgentTabFoot>
    </AgentTabFrame>
  );
}
