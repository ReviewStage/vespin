import {
  MANAGER_FACE_CHARACTER,
  MANAGER_FACE_COLOR,
  type ManagerFace as ManagerFaceValue,
} from "@repo/features/manager-face";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { SIDEBAR_AGENT_HEAD } from "@repo/features/sidebar-agents-model";
import { createContext, type ReactNode, useContext } from "react";
import { ChevronDownIcon, InboxIcon, ListTodoIcon, ZapIcon } from "../../icons/icons.js";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  GearIcon,
  SidebarIcon,
  SidePanelIcon,
} from "../../icons/lucide-glyphs.js";
import { HarnessMark } from "../../marks/harness-mark.js";
import { ProductMark } from "../../marks/product-mark.js";
import { STATUS_TONE } from "../../status-tone.js";
import { AVATAR_OUTLINE, AVATAR_SIZE, Avatar, type AvatarSize } from "../avatar/avatar.js";
import { IconButton } from "../button/button.js";
import { GROUP_HEADING, GroupHeader } from "../group-header/group-header.js";
import {
  LIST_DENSITY,
  LIST_ROW_CURRENT,
  LIST_ROW_INK,
  List,
  ListRow,
} from "../list-row/list-row.js";
import {
  MANAGER_FACE_SIZE,
  ManagerFace,
  type ManagerFaceSize,
} from "../manager-face/manager-face.js";
import { NAV_CURRENT, NAV_ITEM_VARIANT, NavItem } from "../nav-item/nav-item.js";
import { SidebarPlaces, SidebarRule } from "../sidebar/sidebar.js";
import { TEXT_ELEMENT, Text } from "../text/text.js";
import { TEXT_VARIANT } from "../text/text-role.js";
import { Time } from "../time/time.js";
import { WorkingMark } from "../working-mark/working-mark.js";
import { MINUTE, STORY_NOW, still } from "./landing-story.js";

export const DESKTOP_PLACE = {
  CHIEF: "chief",
  INBOX: "inbox",
  TASK: "task",
  AUTOMATIONS: "automations",
} as const;

export type DesktopPlace = (typeof DESKTOP_PLACE)[keyof typeof DESKTOP_PLACE];

type SidebarAgent = {
  readonly id: string;
  readonly name: string;
  readonly working: boolean;
  readonly ago: number;
};

const OTHER_AGENTS: readonly SidebarAgent[] = [
  { id: "invites", name: "Invite emails", working: true, ago: 1 },
  { id: "digest", name: "Digest template", working: true, ago: 25 },
  { id: "export", name: "Billing export", working: false, ago: 180 },
];

export type LandingPerson = {
  readonly name: string;
  readonly picture?: string | undefined;
};

export type LandingCast = {
  readonly member: LandingPerson;
  readonly teammate: LandingPerson;
};

const OWN_CAST: LandingCast = {
  member: { name: "Charles Pan" },
  teammate: { name: "Dean Stratakos" },
};

const LandingCastContext = createContext<LandingCast>(OWN_CAST);

export const LandingCastProvider = LandingCastContext.Provider;

export function useLandingMember(): LandingPerson {
  return useContext(LandingCastContext).member;
}

export function useLandingTeammate(): LandingPerson {
  return useContext(LandingCastContext).teammate;
}

export function WorkspaceFace({ size }: { size: AvatarSize }): React.JSX.Element {
  return (
    <Avatar
      name={PRODUCT_NAME}
      size={size}
      outline={AVATAR_OUTLINE.TILE}
      glyph={<ProductMark inherit />}
      branded
      decorative
    />
  );
}

export const REPOSITORY = "ReviewStage/vespin";

const CHIEF_OF_STAFF_FACE: ManagerFaceValue = {
  character: MANAGER_FACE_CHARACTER.MUG,
  color: MANAGER_FACE_COLOR.BLUE,
};

export function agentFace(name: string, size: AvatarSize): ReactNode {
  return (
    <Avatar
      name={name}
      outline={AVATAR_OUTLINE.SQUARE}
      size={size}
      glyph={<HarnessMark provider={MODEL_PROVIDER.ANTHROPIC} />}
      decorative
    />
  );
}

function TitleBarControls(): React.JSX.Element {
  return (
    <div className="ui-landing-title-bar">
      <span className="ui-landing-title-bar-start">
        <IconButton icon={<SidebarIcon />} label="Hide sidebar" onClick={still} />
      </span>
      <span className="ui-landing-title-bar-history">
        <IconButton icon={<ArrowLeftIcon />} label="Back" onClick={still} />
        <IconButton icon={<ArrowRightIcon />} label="Forward" disabled onClick={still} />
      </span>
    </div>
  );
}

export function SidePanelToggle(): React.JSX.Element {
  return (
    <span className="ui-landing-title-bar-end">
      <IconButton icon={<SidePanelIcon />} label="Hide side panel" onClick={still} />
    </span>
  );
}

export const CHIEF_OF_STAFF = SIDEBAR_AGENT_HEAD.CHIEF_OF_STAFF;

export function ChiefOfStaffFace({ size }: { size: ManagerFaceSize }): React.JSX.Element {
  return <ManagerFace face={CHIEF_OF_STAFF_FACE} size={size} />;
}

export function DesktopPlaces({
  place,
  needYou = 2,
  go,
}: {
  place: DesktopPlace;
  needYou?: number | undefined;
  go?: ((place: DesktopPlace) => void) | undefined;
}): React.JSX.Element {
  const current = (shown: DesktopPlace) => (place === shown ? NAV_CURRENT.PAGE : undefined);
  const press = (to: DesktopPlace) => (go === undefined ? undefined : () => go(to));

  return (
    <SidebarPlaces label="Places">
      <NavItem
        icon={<InboxIcon />}
        current={current(DESKTOP_PLACE.INBOX)}
        count={{ value: needYou, noun: "need you", tone: STATUS_TONE.ATTENTION }}
        onClick={press(DESKTOP_PLACE.INBOX)}
      >
        Inbox
      </NavItem>
      <NavItem icon={<ListTodoIcon />}>Tasks</NavItem>
      <NavItem icon={<ZapIcon />} current={current(DESKTOP_PLACE.AUTOMATIONS)}>
        Automations
      </NavItem>
    </SidebarPlaces>
  );
}

export function SidebarAgentRow({
  name,
  leading,
  working,
  ago,
  current,
  unread = false,
}: {
  name: string;
  leading: ReactNode;
  working: boolean;
  ago: number;
  current: boolean;
  unread?: boolean | undefined;
}): React.JSX.Element {
  return (
    <ListRow
      density={LIST_DENSITY.DENSE}
      ink={LIST_ROW_INK.SIDEBAR}
      leading={leading}
      title={name}
      meta={
        <span className="ui-landing-row-time">
          {working ? <WorkingMark /> : null}
          <Time at={STORY_NOW - ago * MINUTE} now={STORY_NOW} hint={false} />
        </span>
      }
      current={current ? LIST_ROW_CURRENT.PAGE : undefined}
      unread={unread}
      onPress={still}
    />
  );
}

export function ChiefOfStaffGroup({
  current,
  ago,
}: {
  current: boolean;
  ago: number;
}): React.JSX.Element {
  return (
    <nav className="ui-landing-sidebar-group" aria-label={CHIEF_OF_STAFF}>
      <List label={CHIEF_OF_STAFF} density={LIST_DENSITY.DENSE}>
        <SidebarAgentRow
          name={CHIEF_OF_STAFF}
          leading={<ChiefOfStaffFace size={MANAGER_FACE_SIZE.ROW} />}
          working={false}
          ago={ago}
          current={current}
        />
      </List>
    </nav>
  );
}

export function DesktopSidebar({
  place,
  openAgent,
}: {
  place: DesktopPlace;
  openAgent?: string | undefined;
}): React.JSX.Element {
  const member = useLandingMember();

  return (
    <aside className="ui-landing-sidebar">
      <TitleBarControls />
      <div className="ui-landing-workspace">
        <NavItem variant={NAV_ITEM_VARIANT.IDENTITY} mark={<ChevronDownIcon />}>
          <span className="ui-landing-workspace-ref">
            <WorkspaceFace size={AVATAR_SIZE.CARD} />
            <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.SECTION}>
              {PRODUCT_NAME}
            </Text>
          </span>
        </NavItem>
      </div>
      <DesktopPlaces place={place} />
      <SidebarRule />
      <ChiefOfStaffGroup current={place === DESKTOP_PLACE.CHIEF} ago={4} />
      <nav className="ui-landing-sidebar-group" aria-label={SIDEBAR_AGENT_HEAD.OTHER_AGENTS}>
        <GroupHeader heading={GROUP_HEADING.NONE} label={SIDEBAR_AGENT_HEAD.OTHER_AGENTS} />
        <List label={SIDEBAR_AGENT_HEAD.OTHER_AGENTS} density={LIST_DENSITY.DENSE}>
          {OTHER_AGENTS.map((agent) => (
            <SidebarAgentRow
              key={agent.id}
              name={agent.name}
              leading={agentFace(agent.name, AVATAR_SIZE.ROW)}
              working={agent.working}
              ago={agent.ago}
              current={agent.id === openAgent}
            />
          ))}
        </List>
      </nav>
      <div className="ui-landing-sidebar-foot">
        <NavItem
          variant={NAV_ITEM_VARIANT.IDENTITY}
          icon={
            <Avatar name={member.name} src={member.picture} size={AVATAR_SIZE.ACCOUNT} decorative />
          }
        >
          {member.name}
        </NavItem>
        <IconButton icon={<GearIcon />} label="Settings" onClick={still} />
      </div>
    </aside>
  );
}
