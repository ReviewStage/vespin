import type { IntegrationProvider } from "@repo/features/integration-wire";
import type { TasksView } from "@repo/features/planning-view";
import type { ActKind, ActPayload, ActResultFor } from "@repo/host/acts";
import type { AppInboxTask, AppInboxTaskHolding } from "@repo/host/app-state";
import type { VoiceView } from "#shared/messages/voice-view";
import type { SidebarCollapse } from "../desktop/sidebar-collapse";
import type { MainTab } from "../tasks/use-main-tabs";
import type { HistorySpot } from "../tasks/use-plan-history";
import type { TasksControl } from "../tasks/use-tasks-tab";
import type { SidePanelState, SidePanelTab } from "../tasks/use-side-panel";
import type { SettingsView } from "../settings-views";

export const NEVER: unique symbol = Symbol("shot-never");

export type ShotAnswer<Kind extends ActKind> = (
  payload: ActPayload<Kind>,
) => ActResultFor<Kind> | typeof NEVER | undefined;

export type ShotAnswers = { readonly [Kind in ActKind]?: ShotAnswer<Kind> };

export interface ShotStageContext {
  readonly tasks: TasksControl;
  readonly sidebar: SidebarCollapse;
  readonly openSettings: (view: SettingsView) => void;
}

export interface ShotStep {
  readonly key: string;
  readonly ready: (context: ShotStageContext) => boolean;
  readonly run: (context: ShotStageContext) => void;
}

export interface ShotLayout {
  readonly sidebarCollapsed?: boolean;
  readonly summaryPinned?: boolean;
  readonly sidePanelFullScreen?: boolean;
  readonly sidePanelTabs?: readonly SidePanelTab[];
  readonly sidePanelFile?: string;
  readonly mainTab?: MainTab;
  readonly settingsView?: SettingsView;
  readonly history?: HistorySpot;
  readonly palette?: { readonly query: string };
  readonly hoverTaskId?: string;
  readonly bylines?: boolean;
}

export interface ShotSpec {
  readonly tasks: TasksView;
  readonly sidePanel?: SidePanelState;
  readonly call?: Pick<VoiceView, "voiceStatus" | "callPlanId" | "callTranscript">;
  readonly answers?: ShotAnswers;
  readonly inbox?: {
    readonly waiting: readonly AppInboxTask[];
    readonly tasks: readonly AppInboxTaskHolding[];
  };
  readonly integrations?: {
    readonly hidden: readonly IntegrationProvider[];
    readonly accounts: Partial<Record<IntegrationProvider, string>>;
    readonly github?: string;
  };
  readonly layout?: ShotLayout;
  readonly steps?: readonly ShotStep[];
}
