import { TASK_STATUS, type TaskStatus } from "@repo/features/task-wire";
import type { ReactNode } from "react";
import {
  CheckIcon,
  CircleDashedIcon,
  GLYPH,
  InboxIcon,
  MessageSquareIcon,
  PlugIcon,
  Undo2Icon,
} from "../../icons/icons.js";
import { GearIcon, MicrophoneIcon, PlusIcon } from "../../icons/lucide-glyphs.js";
import { TaskStatusMark } from "../../marks/task-marks.js";
import { STATUS_TONE } from "../../status-tone.js";
import { AVATAR_SIZE, Avatar } from "../avatar/avatar.js";
import { BUTTON_SIZE, BUTTON_VARIANT, Button, IconButton } from "../button/button.js";
import { CHIP_LOOK, Chip, ChipName } from "../chip/chip.js";
import { ComposerBody } from "../composer-frame/composer-body.js";
import { ComposerFoot } from "../composer-frame/composer-foot.js";
import { ComposerFrame } from "../composer-frame/composer-frame.js";
import { FeedCard } from "../feed-card/feed-card.js";
import { INLINE_REF_LOOK, InlineRef } from "../inline-ref/inline-ref.js";
import { MANAGER_FACE_SIZE } from "../manager-face/manager-face.js";
import { ChannelMessage } from "../message/channel-message.js";
import { MoreButton } from "../more-button/more-button.js";
import { TABS_GROUND, TABS_MARK, Tab, Tabs } from "../tabs/tabs.js";
import { TEXT_ELEMENT, Text } from "../text/text.js";
import { TEXT_VARIANT } from "../text/text-role.js";
import { TEXT_AREA_LOOK, TextArea } from "../text-field/text-field.js";
import { Time } from "../time/time.js";
import { TypingCaret } from "./landing-caret.js";
import {
  type LandingPerson,
  type ManagerId,
  ManagerMark,
  TEAM,
  useLandingMember,
} from "./landing-desktop.js";
import { MINUTE, STORY_NOW, still } from "./landing-story.js";

const SPEAKER = {
  MEMBER: "member",
  MANAGER: "manager",
} as const;

export type Speaker =
  | { readonly kind: typeof SPEAKER.MEMBER }
  | { readonly kind: typeof SPEAKER.MANAGER; readonly manager: ManagerId };

export const MEMBER_SPEAKER: Speaker = { kind: SPEAKER.MEMBER };

export function managerSpeaker(manager: ManagerId): Speaker {
  return { kind: SPEAKER.MANAGER, manager };
}

function personFace(person: LandingPerson): ReactNode {
  return <Avatar name={person.name} src={person.picture} size={AVATAR_SIZE.ROW} decorative />;
}

export function TeamMessage({
  from,
  ago,
  working = false,
  under,
  children,
}: {
  from: Speaker;
  ago: number;
  working?: boolean | undefined;
  under?: ReactNode;
  children: ReactNode;
}): React.JSX.Element {
  const member = useLandingMember();
  const manager = from.kind === SPEAKER.MANAGER ? from.manager : undefined;

  return (
    <ChannelMessage
      avatar={
        manager === undefined ? (
          personFace(member)
        ) : (
          <ManagerMark manager={manager} size={MANAGER_FACE_SIZE.MESSAGE} working={working} />
        )
      }
      name={manager === undefined ? member.name : TEAM[manager].name}
      at={<Time at={STORY_NOW - ago * MINUTE} now={STORY_NOW} hint={false} />}
      under={under}
    >
      {children}
    </ChannelMessage>
  );
}

export function ManagerRef({ manager }: { manager: ManagerId }): React.JSX.Element {
  return (
    <InlineRef
      look={INLINE_REF_LOOK.PILL}
      glyph={<ManagerMark manager={manager} size={MANAGER_FACE_SIZE.WORDS} />}
      label={TEAM[manager].name}
      hint={false}
    />
  );
}

export function TaskRef({
  name,
  status = TASK_STATUS.IN_PROGRESS,
}: {
  name: string;
  status?: TaskStatus | undefined;
}): React.JSX.Element {
  return (
    <InlineRef
      look={INLINE_REF_LOOK.PILL}
      glyph={<TaskStatusMark status={status} />}
      label={name}
      hint={false}
    />
  );
}

export function AskPresses({
  options,
  picked,
}: {
  options: readonly string[];
  picked: string | null;
}): React.JSX.Element {
  return (
    <span className="ui-landing-ask-presses">
      {options.map((option, at) => (
        <Button
          key={option}
          variant={BUTTON_VARIANT.OUTLINE}
          size={BUTTON_SIZE.COMPACT}
          pressed={picked === option}
          icon={at === 0 ? <CheckIcon /> : <Undo2Icon />}
          onClick={still}
        >
          {option}
        </Button>
      ))}
    </span>
  );
}

export function ChatComposer({
  label,
  words = "",
  typing = false,
  rows = 1,
  tools = true,
}: {
  label: string;
  words?: string | undefined;
  typing?: boolean | undefined;
  rows?: number | undefined;
  tools?: boolean | undefined;
}): React.JSX.Element {
  const sendable = words.trim() !== "";

  return (
    <ComposerFrame>
      <ComposerBody>
        <div className="ui-hero-composer-field">
          <TypingCaret words={words} typing={typing}>
            <TextArea
              label={label}
              value={words}
              placeholder={label}
              look={TEXT_AREA_LOOK.BARE}
              rows={rows}
              onChange={still}
            />
          </TypingCaret>
        </div>
      </ComposerBody>
      <ComposerFoot
        send={{ label: "Send", empty: !sendable, onSend: sendable ? still : undefined }}
        tools={
          <>
            <IconButton icon={<PlusIcon />} label="Attach files" onClick={still} />
            {tools ? (
              <>
                <Chip look={CHIP_LOOK.TOOLBAR} onClick={still}>
                  <ChipName>
                    <span className="ui-hero-chip-words">
                      <span className="ui-hero-cloud">
                        <GLYPH.CLOUD />
                      </span>
                      Cloud
                    </span>
                  </ChipName>
                </Chip>
                <IconButton icon={<PlugIcon />} label="Forward a port" onClick={still} />
              </>
            ) : null}
          </>
        }
        actions={<IconButton icon={<MicrophoneIcon />} label="Dictate" onClick={still} />}
      />
    </ComposerFrame>
  );
}

export function ManagerAskCard({
  manager,
  ago,
  words,
  options,
  picked,
  answered,
  current = false,
}: {
  manager: ManagerId;
  ago: number;
  words: ReactNode;
  options: readonly string[];
  picked: string | null;
  answered: boolean;
  current?: boolean | undefined;
}): React.JSX.Element {
  return (
    <FeedCard
      place={TEAM[manager].name}
      glyph={<ManagerMark manager={manager} size={MANAGER_FACE_SIZE.WORDS} />}
      onOpenPlace={still}
      unread={!answered}
      need={answered ? undefined : "Asked you"}
      current={current}
    >
      <TeamMessage from={managerSpeaker(manager)} ago={ago}>
        <Text>{words}</Text>
      </TeamMessage>
      {answered ? (
        <TeamMessage from={MEMBER_SPEAKER} ago={0}>
          <Text>{picked === null ? "Answered" : `Chose “${picked}”.`}</Text>
        </TeamMessage>
      ) : (
        <div className="ui-landing-ask-reply">
          <AskPresses options={options} picked={picked} />
          <ChatComposer label="Add a note" tools={false} />
        </div>
      )}
    </FeedCard>
  );
}

export function NoticeCard({
  manager,
  ago,
  children,
}: {
  manager: ManagerId;
  ago: number;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <FeedCard
      place={TEAM[manager].name}
      glyph={<ManagerMark manager={manager} size={MANAGER_FACE_SIZE.WORDS} />}
      onOpenPlace={still}
    >
      <TeamMessage from={managerSpeaker(manager)} ago={ago}>
        {children}
      </TeamMessage>
    </FeedCard>
  );
}

export function ManagerPageHead({
  manager,
  asks,
}: {
  manager: ManagerId;
  asks?: number | undefined;
}): React.JSX.Element {
  return (
    <div className="ui-landing-manager-head">
      <div className="ui-landing-manager-title">
        <span className="ui-landing-manager-name">
          <ManagerMark manager={manager} size={MANAGER_FACE_SIZE.MESSAGE} />
          <Text as={TEXT_ELEMENT.H2} variant={TEXT_VARIANT.SECTION}>
            {TEAM[manager].name}
          </Text>
        </span>
        <span className="ui-landing-manager-acts">
          <IconButton icon={<GearIcon />} label="Settings" onClick={still} />
          <MoreButton thing="Manager" onClick={still} />
        </span>
      </div>
      <Tabs label="Views" ground={TABS_GROUND.GROUND} mark={TABS_MARK.UNDERLINE}>
        <Tab icon={<MessageSquareIcon />} label="Messages" selected onSelect={still} />
        <Tab
          icon={<InboxIcon />}
          label="Inbox"
          detail={asks === undefined ? undefined : String(asks)}
          detailTone={STATUS_TONE.ATTENTION}
          selected={false}
          onSelect={still}
        />
        <Tab icon={<CircleDashedIcon />} label="Overview" selected={false} onSelect={still} />
      </Tabs>
    </div>
  );
}
