import {
  MANAGER_VIEW,
  MANAGER_VIEW_WORDS,
  type ManagerView,
} from "@repo/features/manager-overview-model";
import { SURFACE_KIND } from "@repo/features/surface-open";
import { loadingWords } from "@repo/features/words";
import {
  CallButton,
  CHOICE_BAR_LOOK,
  ChoiceBar,
  type ChoiceItem,
  type CountPart,
  DeveloperMark,
  FILL_ELEMENT,
  Fill,
  IconButton,
  MoreButton,
  PaneBar,
  SKELETON_KIND,
  Skeleton,
  Toolbar,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { loadMarkdown } from "@repo/ui/markdown-load";
import { useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { PlaceholderScope } from "../placeholder-scope.js";
import { AgentTabSkeleton } from "../tasks/agent-tab-skeleton.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { useChiefOfStaff } from "../tasks/workspace-managers.js";
import { PhoneBack, PhoneHead, type TaskHeadBack } from "./phone-head.js";
import { SHELL_MARK, useShellMark } from "./shell-marks.js";

export const PHONE_PLACE = "agent";

export const AGENT_THING = "Agent";

export const MANAGER_VIEWS_LABEL = MANAGER_VIEW_WORDS.LABEL;

export const SETTINGS = "Settings";

const AGENT_ROUTE_SURFACES = [
  SURFACE_KIND.CHAT,
  SURFACE_KIND.TRANSCRIPT,
  SURFACE_KIND.TASK,
] as const;

const MANAGER_SKELETON = {
  FACE: "var(--spacing-manager-face-row)",
  NAME: "144px",
} as const;

const MANAGER_VIEW_ORDER_ALL: readonly ManagerView[] = Object.values(MANAGER_VIEW).filter(
  (view) => view !== MANAGER_VIEW.TRANSCRIPT,
);

const NO_COUNTS = { open: 0, pinned: 0 } as const;

function holdView(): void {}

function holdCall(): void {}

function tabCount(count: number): readonly CountPart[] | undefined {
  return count === 0 ? undefined : [{ text: String(count) }];
}

export function managerViews(
  counts: { readonly open: number; readonly pinned: number },
  shown: readonly ManagerView[] = MANAGER_VIEW_ORDER_ALL,
): readonly ChoiceItem<ManagerView>[] {
  const items: readonly ChoiceItem<ManagerView>[] = [
    {
      value: MANAGER_VIEW.MESSAGES,
      label: MANAGER_VIEW_WORDS[MANAGER_VIEW.MESSAGES],
      icon: <GLYPH.COMMENT />,
    },
    {
      value: MANAGER_VIEW.INBOX,
      label: MANAGER_VIEW_WORDS[MANAGER_VIEW.INBOX],
      count: tabCount(counts.open),
      icon: <GLYPH.INBOX />,
    },
    {
      value: MANAGER_VIEW.CHAT_PINS,
      label: MANAGER_VIEW_WORDS[MANAGER_VIEW.CHAT_PINS],
      count: tabCount(counts.pinned),
      icon: <GLYPH.PIN />,
    },
    {
      value: MANAGER_VIEW.OVERVIEW,
      label: MANAGER_VIEW_WORDS[MANAGER_VIEW.OVERVIEW],
      icon: <GLYPH.STATUS />,
    },
    {
      value: MANAGER_VIEW.TRANSCRIPT,
      label: MANAGER_VIEW_WORDS[MANAGER_VIEW.TRANSCRIPT],
      icon: <GLYPH.TERMINAL />,
      mark: <DeveloperMark />,
    },
  ];

  return items.filter((item) => shown.includes(item.value));
}

function ManagerPageSkeleton({ back }: { back: React.ReactNode | undefined }): React.JSX.Element {
  const name = <Skeleton width={MANAGER_SKELETON.NAME} />;
  const more = <MoreButton thing={AGENT_THING} disabled />;

  return (
    <PlaceholderScope surfaces={AGENT_ROUTE_SURFACES}>
      {back === undefined ? (
        <>
          <Toolbar
            lead={<Skeleton kind={SKELETON_KIND.CIRCLE} width={MANAGER_SKELETON.FACE} />}
            title={name}
            actions={
              <>
                <CallButton disabled onPress={holdCall} />
                <IconButton icon={<GLYPH.SETTINGS />} label={SETTINGS} disabled />
                {more}
              </>
            }
          />
          <PaneBar
            middle={
              <ChoiceBar
                label={MANAGER_VIEWS_LABEL}
                items={managerViews(NO_COUNTS)}
                value={MANAGER_VIEW.MESSAGES}
                look={CHOICE_BAR_LOOK.UNDERLINE}
                disabled
                onChange={holdView}
              />
            }
          />
        </>
      ) : (
        <PhoneHead place={PHONE_PLACE} start={back} title={name} end={more} />
      )}
      <Fill className="desktop-task-column">
        <Fill as={FILL_ELEMENT.SECTION} className="desktop-agent">
          <AgentTabSkeleton label={loadingWords("the agent")} chat />
        </Fill>
      </Fill>
    </PlaceholderScope>
  );
}

export function ChiefOfStaffHome({
  tasks,
  away,
}: {
  tasks: TasksControl;
  away?: TaskHeadBack | undefined;
}): React.JSX.Element {
  const { workspace } = tasks;
  const chief = useChiefOfStaff(workspace?.id, tasks.me, tasks.signedIn, tasks.agentsCarried);
  const navigate = useNavigate();
  const step = workspace?.slug ?? workspace?.id;
  const chiefId = chief.agent?.id;

  useEffect(() => {
    void loadMarkdown();
  }, []);

  useEffect(() => {
    if (chiefId === undefined || step === undefined) return;
    void navigate({
      to: "/$workspace/agent/$agentId",
      params: { workspace: step, agentId: chiefId },
      replace: true,
    });
  }, [navigate, chiefId, step]);

  return (
    <div className="desktop-task relative flex min-h-0 flex-1" data-panel-open="false">
      <Fill as={FILL_ELEMENT.SECTION} className="agent-page" aria-label="Agent" data-chat="">
        <ManagerPageSkeleton back={away === undefined ? undefined : null} />
      </Fill>
    </div>
  );
}

export function AgentPageLoading({ away }: { away?: TaskHeadBack | undefined }): React.JSX.Element {
  useShellMark(SHELL_MARK.TASK_PAGE);

  return (
    <div className="desktop-task relative flex min-h-0 flex-1" data-panel-open="false">
      <Fill as={FILL_ELEMENT.SECTION} className="agent-page" aria-label="Agent" data-chat="">
        <ManagerPageSkeleton back={away === undefined ? undefined : <PhoneBack back={away} />} />
      </Fill>
    </div>
  );
}
