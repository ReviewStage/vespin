import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { TASK_STATUS, type TaskStatus } from "@repo/features/task-wire";
import { createContext, type ReactNode, useContext } from "react";
import { ChevronDownIcon, GLYPH, InboxIcon, ListTodoIcon, ZapIcon } from "../../icons/icons.js";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  GearIcon,
  SearchIcon,
  SidebarIcon,
  SidePanelIcon,
} from "../../icons/lucide-glyphs.js";
import { HarnessMark } from "../../marks/harness-mark.js";
import { ProductMark } from "../../marks/product-mark.js";
import { TaskStatusMark } from "../../marks/task-marks.js";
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
import { NAV_CURRENT, NAV_ITEM_VARIANT, NavItem } from "../nav-item/nav-item.js";
import { SidebarPlaces, SidebarRule } from "../sidebar/sidebar.js";
import { TEXT_ELEMENT, Text } from "../text/text.js";
import { TEXT_VARIANT } from "../text/text-role.js";
import { Time } from "../time/time.js";
import { WorkingMark } from "../working-mark/working-mark.js";
import { MINUTE, STORY_NOW, still } from "./landing-story.js";

export const DESKTOP_PLACE = {
  HOME: "home",
  INBOX: "inbox",
  TASK: "task",
  AUTOMATIONS: "automations",
} as const;

export type DesktopPlace = (typeof DESKTOP_PLACE)[keyof typeof DESKTOP_PLACE];

type SidebarTask = {
  readonly id: string;
  readonly name: string;
  readonly status: TaskStatus;
  readonly working: boolean;
  readonly ago: number;
};

const MY_TASKS: readonly { readonly repository: string; readonly tasks: readonly SidebarTask[] }[] =
  [
    {
      repository: "vespin",
      tasks: [
        {
          id: "invites",
          name: "Teammate invitations",
          status: TASK_STATUS.IN_PROGRESS,
          working: true,
          ago: 1,
        },
        {
          id: "digest",
          name: "Weekly digest email",
          status: TASK_STATUS.IN_PROGRESS,
          working: true,
          ago: 25,
        },
      ],
    },
    {
      repository: "stage-cli",
      tasks: [
        {
          id: "export",
          name: "Billing export",
          status: TASK_STATUS.TODO,
          working: false,
          ago: 180,
        },
      ],
    },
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
      <NavItem icon={<SearchIcon />}>Search</NavItem>
      <NavItem
        icon={<GLYPH.HOME />}
        current={current(DESKTOP_PLACE.HOME)}
        onClick={press(DESKTOP_PLACE.HOME)}
      >
        Home
      </NavItem>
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

export function DesktopSidebar({
  place,
  openTask,
}: {
  place: DesktopPlace;
  openTask?: string | undefined;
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
      <nav className="ui-landing-sidebar-group" aria-label="My tasks">
        <GroupHeader heading={GROUP_HEADING.NONE} label="My tasks" />
        {MY_TASKS.map((group) => (
          <div key={group.repository} className="ui-landing-repository">
            <GroupHeader
              heading={GROUP_HEADING.NONE}
              glyph={<GLYPH.REPOSITORY />}
              label={group.repository}
            />
            <List label={group.repository} density={LIST_DENSITY.DENSE}>
              {group.tasks.map((task) => (
                <ListRow
                  key={task.id}
                  density={LIST_DENSITY.DENSE}
                  ink={LIST_ROW_INK.SIDEBAR}
                  leading={<TaskStatusMark status={task.status} />}
                  title={task.name}
                  meta={
                    <span className="ui-landing-row-time">
                      {task.working ? <WorkingMark /> : null}
                      <Time at={STORY_NOW - task.ago * MINUTE} now={STORY_NOW} hint={false} />
                    </span>
                  }
                  current={task.id === openTask ? LIST_ROW_CURRENT.PAGE : undefined}
                  onPress={still}
                />
              ))}
            </List>
          </div>
        ))}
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
