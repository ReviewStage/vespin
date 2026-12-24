import {
  MANAGER_FACE_CHARACTER,
  MANAGER_FACE_COLOR,
  type ManagerFace as ManagerFaceValue,
} from "@repo/features/manager-face";
import {
  MANAGER_TEMPLATE_DRAFT,
  type ManagerTemplateDraft,
} from "@repo/features/manager-templates";
import { MODEL_PROVIDER, type ModelProvider } from "@repo/features/models-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { STATUS_TONE } from "@repo/features/status-tone";
import { APP_COMMAND, APP_SHORTCUTS } from "@repo/settings/shortcuts";
import { createContext, type ReactNode, useContext } from "react";
import { ChevronDownIcon, InboxIcon } from "../../icons/icons.js";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CommentsIcon,
  EllipsisIcon,
  GearIcon,
  PlusIcon,
  SidebarIcon,
} from "../../icons/lucide-glyphs.js";
import { HarnessMark } from "../../marks/harness-mark.js";
import { ProductMark } from "../../marks/product-mark.js";
import { AVATAR_OUTLINE, AVATAR_SIZE, Avatar, type AvatarSize } from "../avatar/avatar.js";
import { IconButton } from "../button/button.js";
import {
  LIST_DENSITY,
  LIST_ROW_CURRENT,
  LIST_ROW_INK,
  List,
  ListRow,
  type ListRowFold,
  type ListRowNest,
} from "../list-row/list-row.js";
import {
  MANAGER_FACE_SIZE,
  ManagerFace,
  type ManagerFaceSize,
} from "../manager-face/manager-face.js";
import { NAV_CURRENT, NAV_ITEM_VARIANT, NavItem } from "../nav-item/nav-item.js";
import { RowCount } from "../row-count/row-count.js";
import { PrivateMark } from "../row-mark/row-mark.js";
import { Shortcut } from "../shortcut/shortcut.js";
import { SidebarAccountRow, SidebarFoot, SidebarPlaces, SidebarRule } from "../sidebar/sidebar.js";
import {
  TileColumn,
  TileColumnAction,
  TileColumnItem,
  TileColumnList,
  WorkspaceTilePress,
} from "../tile-column/tile-column.js";
import { Time } from "../time/time.js";
import { TitleSearch } from "../title-search/title-search.js";
import { WorkingMark } from "../working-mark/working-mark.js";
import { MINUTE, STORY_NOW, still } from "./landing-story.js";

export const DESKTOP_PLACE = {
  INBOX: "inbox",
  MANAGER: "manager",
} as const;

export type DesktopPlace = (typeof DESKTOP_PLACE)[keyof typeof DESKTOP_PLACE];

export const MANAGER = {
  CHIEF: "chief",
  BACKEND: "backend",
  FRONTEND: "frontend",
  QA: "qa",
} as const;

export type ManagerId = (typeof MANAGER)[keyof typeof MANAGER];

export type TeamMember = { readonly name: string; readonly face: ManagerFaceValue };

function templateMember(draft: ManagerTemplateDraft): TeamMember {
  return { name: draft.name, face: draft.face };
}

export const TEAM: Readonly<Record<ManagerId, TeamMember>> = {
  [MANAGER.CHIEF]: {
    name: "Chief of Staff",
    face: {
      character: MANAGER_FACE_CHARACTER.GHOST,
      color: MANAGER_FACE_COLOR.BLUE,
      emoji: "👨‍💼",
    },
  },
  [MANAGER.BACKEND]: templateMember(MANAGER_TEMPLATE_DRAFT.backend),
  [MANAGER.FRONTEND]: templateMember(MANAGER_TEMPLATE_DRAFT.frontend),
  [MANAGER.QA]: templateMember(MANAGER_TEMPLATE_DRAFT.qa),
};

const MANAGERS_LISTED: readonly ManagerId[] = [MANAGER.BACKEND, MANAGER.FRONTEND, MANAGER.QA];

export type RosterAgent = {
  readonly id: string;
  readonly name: string;
  readonly manager: ManagerId;
  readonly provider: ModelProvider;
  readonly working: boolean;
  readonly waits: number;
  readonly ago: number;
};

export const ROSTER_AGENTS: readonly RosterAgent[] = [
  {
    id: "rate-limit",
    name: "Stay under GitHub's rate limit",
    manager: MANAGER.BACKEND,
    provider: MODEL_PROVIDER.ANTHROPIC,
    working: true,
    waits: 0,
    ago: 3,
  },
  {
    id: "digest",
    name: "Weekly digest email",
    manager: MANAGER.BACKEND,
    provider: MODEL_PROVIDER.OPENAI,
    working: false,
    waits: 0,
    ago: 40,
  },
  {
    id: "onboarding",
    name: "Onboarding checklist",
    manager: MANAGER.FRONTEND,
    provider: MODEL_PROVIDER.ANTHROPIC,
    working: true,
    waits: 0,
    ago: 12,
  },
  {
    id: "flaky",
    name: "Quarantine the billing export test",
    manager: MANAGER.QA,
    provider: MODEL_PROVIDER.GOOGLE,
    working: false,
    waits: 0,
    ago: 95,
  },
];

export function ManagerMark({
  manager,
  size = MANAGER_FACE_SIZE.ROW,
  working = false,
}: {
  manager: ManagerId;
  size?: ManagerFaceSize | undefined;
  working?: boolean | undefined;
}): React.JSX.Element {
  return <ManagerFace face={TEAM[manager].face} size={size} working={working} />;
}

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

const MANAGER_IDLE_MINUTES = 60 * 24;

const MANAGER_FOLD = { open: true, onOpenChange: still } as const;

function DesktopPlaces({
  place,
  unread,
}: {
  place: DesktopPlace;
  unread: boolean;
}): React.JSX.Element {
  return (
    <SidebarPlaces label="Places">
      <NavItem
        icon={<InboxIcon />}
        current={place === DESKTOP_PLACE.INBOX ? NAV_CURRENT.PAGE : undefined}
        unread={unread}
      >
        Inbox
      </NavItem>
      <NavItem icon={<EllipsisIcon />}>More</NavItem>
    </SidebarPlaces>
  );
}

function RosterAgentRow({
  agent,
  nest,
}: {
  agent: RosterAgent;
  nest: ListRowNest;
}): React.JSX.Element {
  return (
    <ListRow
      density={LIST_DENSITY.DENSE}
      ink={LIST_ROW_INK.SIDEBAR}
      depth={2}
      nest={nest}
      lineage
      leading={agent.working ? <WorkingMark /> : <HarnessMark provider={agent.provider} />}
      title={agent.name}
      meta={
        <span className="ui-landing-row-time">
          <RowCount value={agent.waits} noun="needs you" tone={STATUS_TONE.ATTENTION} />
          <Time at={STORY_NOW - agent.ago * MINUTE} now={STORY_NOW} hint={false} />
        </span>
      }
      onPress={still}
    />
  );
}

function ManagerRow({
  manager,
  current,
  working,
  ago,
  nest,
  fold,
}: {
  manager: ManagerId;
  current: boolean;
  working: boolean;
  ago: number;
  nest?: ListRowNest | undefined;
  fold?: ListRowFold | undefined;
}): React.JSX.Element {
  const { name } = TEAM[manager];

  return (
    <ListRow
      density={LIST_DENSITY.DENSE}
      ink={LIST_ROW_INK.SIDEBAR}
      depth={nest === undefined ? 0 : 1}
      nest={nest}
      lineage
      fold={fold}
      leading={<ManagerMark manager={manager} working={working} />}
      title={
        manager === MANAGER.CHIEF ? (
          <span className="ui-landing-private-name">
            {name}
            <PrivateMark />
          </span>
        ) : (
          name
        )
      }
      meta={
        <span className="ui-landing-row-time">
          <Time at={STORY_NOW - ago * MINUTE} now={STORY_NOW} hint={false} />
        </span>
      }
      current={current ? LIST_ROW_CURRENT.PAGE : undefined}
      onPress={still}
    />
  );
}

function TeamRoster({
  current,
  agents,
  working,
}: {
  current: ManagerId | undefined;
  agents: readonly RosterAgent[];
  working: readonly ManagerId[];
}): React.JSX.Element {
  const latest = (manager: ManagerId) =>
    Math.min(
      ...agents.filter((agent) => agent.manager === manager).map((agent) => agent.ago),
      MANAGER_IDLE_MINUTES,
    );

  return (
    <nav className="ui-landing-roster" aria-label={TEAM[MANAGER.CHIEF].name}>
      <List label="Managers" density={LIST_DENSITY.DENSE}>
        <ManagerRow
          manager={MANAGER.CHIEF}
          current={current === MANAGER.CHIEF}
          working={working.includes(MANAGER.CHIEF)}
          ago={0}
          fold={{ ...MANAGER_FOLD, label: `Agents of ${TEAM[MANAGER.CHIEF].name}` }}
        />
        {MANAGERS_LISTED.flatMap((manager, place) => {
          const owned = agents.filter((agent) => agent.manager === manager);
          const more = place < MANAGERS_LISTED.length - 1;

          return [
            <ManagerRow
              key={manager}
              manager={manager}
              current={current === manager}
              working={working.includes(manager)}
              ago={latest(manager)}
              nest={{ position: place + 1, size: MANAGERS_LISTED.length }}
              fold={
                owned.length === 0
                  ? undefined
                  : { ...MANAGER_FOLD, label: `Agents of ${TEAM[manager].name}` }
              }
            />,
            ...owned.map((agent, at) => (
              <RosterAgentRow
                key={agent.id}
                agent={agent}
                nest={{ position: at + 1, size: owned.length, rails: [more] }}
              />
            )),
          ];
        })}
      </List>
      <NavItem icon={<PlusIcon />}>New Manager</NavItem>
    </nav>
  );
}

const NO_MANAGERS: readonly ManagerId[] = [];

export function DesktopSidebar({
  place,
  manager,
  unread = false,
  agents = ROSTER_AGENTS,
  working = NO_MANAGERS,
}: {
  place: DesktopPlace;
  manager?: ManagerId | undefined;
  unread?: boolean | undefined;
  agents?: readonly RosterAgent[] | undefined;
  working?: readonly ManagerId[] | undefined;
}): React.JSX.Element {
  const member = useLandingMember();

  return (
    <aside className="ui-landing-sidebar">
      <div className="ui-landing-workspace">
        <NavItem variant={NAV_ITEM_VARIANT.IDENTITY} mark={<ChevronDownIcon />}>
          {PRODUCT_NAME}
        </NavItem>
      </div>
      <div className="ui-landing-sidebar-body">
        <DesktopPlaces place={place} unread={unread} />
        <SidebarRule />
        <TeamRoster
          current={place === DESKTOP_PLACE.MANAGER ? manager : undefined}
          agents={agents}
          working={working}
        />
      </div>
      <SidebarFoot>
        <SidebarAccountRow>
          <NavItem
            variant={NAV_ITEM_VARIANT.IDENTITY}
            icon={
              <Avatar
                name={member.name}
                src={member.picture}
                size={AVATAR_SIZE.ACCOUNT}
                decorative
              />
            }
          >
            {member.name}
          </NavItem>
          <IconButton icon={<CommentsIcon />} label="Send feedback" onClick={still} />
          <IconButton icon={<GearIcon />} label="Settings" onClick={still} />
        </SidebarAccountRow>
      </SidebarFoot>
    </aside>
  );
}

export function DesktopFrame({
  lights,
  sidebar,
  children,
}: {
  lights?: ReactNode;
  sidebar: ReactNode;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <div className="ui-landing-frame">
      <div className="ui-landing-frame-bar">
        <div className="ui-landing-frame-bar-start">
          {lights}
          <IconButton icon={<SidebarIcon />} label="Hide sidebar" onClick={still} />
          <span className="ui-landing-frame-history">
            <IconButton icon={<ArrowLeftIcon />} label="Back" onClick={still} />
            <IconButton icon={<ArrowRightIcon />} label="Forward" disabled onClick={still} />
          </span>
        </div>
        <LandingSearch />
      </div>
      <div className="ui-landing-frame-workspaces">
        <TileColumn label="Workspaces">
          <TileColumnList>
            <TileColumnItem>
              <WorkspaceTilePress label={PRODUCT_NAME} current onPress={still}>
                <WorkspaceFace size={AVATAR_SIZE.CARD} />
              </WorkspaceTilePress>
            </TileColumnItem>
          </TileColumnList>
          <TileColumnAction label="New workspace" icon={<PlusIcon />} onPress={still} />
        </TileColumn>
      </div>
      {sidebar}
      <div className="ui-landing-frame-main">{children}</div>
    </div>
  );
}

export function LandingSearch(): React.JSX.Element {
  return (
    <TitleSearch
      shortcut={<Shortcut chord={APP_SHORTCUTS[APP_COMMAND.COMMAND_PALETTE].chord} />}
      onPress={still}
    >
      {`Search ${PRODUCT_NAME}`}
    </TitleSearch>
  );
}
