import type { ProductEvent } from "@repo/features/analytics";
import type { FeedBadge } from "@repo/features/inbox-feed-model";
import type { LinkDestination } from "@repo/features/link-grammar";
import type { TasksPageAnswer, TasksPageParams } from "@repo/features/tasks-view";
import type { GateStep } from "@repo/host";
import type { AppState } from "@repo/host/app-state";
import type { ComputerUseStatus, PushEvent } from "@repo/host/contract";
import type { ReportAttributes, ThisMacAgentStatus } from "@repo/host/effect";
import type { CompletionSound } from "@repo/wire/app-settings";
import type { DesktopConfig } from "../main/services/desktop-config";

export type HostFacts = Pick<
  DesktopConfig,
  | "stateRoot"
  | "instance"
  | "runMode"
  | "appVersion"
  | "commit"
  | "packaged"
  | "flavor"
  | "platform"
  | "resourceDirectory"
  | "hostedServiceBaseUrl"
  | "launch"
> & {
  readonly nativeDirectory: string;
  readonly translated: boolean;
  readonly installSupported: boolean;
  readonly accountDatabase: boolean;
};

export type ShellSlices = Pick<
  AppState,
  "update" | "audio" | "notifications" | "voiceCall" | "permissionCoach"
>;

export type FollowedState = Pick<AppState, "run" | "account"> & {
  readonly settings: AppState["settings"] | undefined;
  readonly workspaceId: string | undefined;
};

export interface HostWindowFacts {
  readonly id: number;
  readonly panel: boolean;
  readonly fullScreen: boolean;
  readonly held: boolean;
}

export interface MainAnswers {
  readonly stood: (how: {
    readonly failed?: { readonly message: string; readonly stack: string | undefined };
  }) => void;
  readonly stopped: () => void;
  readonly report: (line: {
    readonly message: string;
    readonly attributes?: ReportAttributes | undefined;
  }) => void;
  readonly openExternal: (url: string) => Promise<void>;
  readonly sealAvailable: () => Promise<boolean>;
  readonly seal: (plainText: string) => Promise<string>;
  readonly unseal: (sealed: string) => Promise<string>;
  readonly loginItemStatus: (serviceName: string) => ThisMacAgentStatus;
  readonly setLoginItem: (item: {
    readonly serviceName: string;
    readonly openAtLogin: boolean;
  }) => void;
  readonly inApplications: () => boolean;
  readonly postNotice: (notice: {
    readonly id: string;
    readonly title: string;
    readonly body: string;
  }) => void;
  readonly badge: (badge: FeedBadge) => void;
  readonly chime: (sound: CompletionSound) => void;
  readonly focusPanels: () => void;
  readonly showPlace: (place: LinkDestination) => void;
  readonly askBeforeSignOut: () => Promise<boolean>;
  readonly openAtLogin: (opens: boolean) => void;
  readonly follow: (state: FollowedState) => void;
  readonly gatePassed: (gate: { readonly step: GateStep; readonly at: number }) => void;
}

export interface HostAnswers {
  readonly shell: (moved: Partial<ShellSlices>) => void;
  readonly online: (online: boolean) => void;
  readonly focused: (focused: boolean) => void;
  readonly suspended: (suspended: { readonly at: number }) => void;
  readonly woke: (woken: { readonly slept: boolean }) => void;
  readonly drawn: () => void;
  readonly windowMoved: (
    moved: Pick<HostWindowFacts, "id"> & Partial<Pick<HostWindowFacts, "fullScreen" | "held">>,
  ) => void;
  readonly windowGone: (id: number) => void;
  readonly push: (pushed: { readonly windowId: number; readonly event: PushEvent }) => void;
  readonly noticeEnded: (ended: { readonly id: string; readonly clicked: boolean }) => void;
  readonly recordEvent: (event: Pick<ProductEvent, "name" | "properties">) => Promise<void>;
  readonly tasksPage: (page: TasksPageParams) => Promise<TasksPageAnswer>;
  readonly computerPermissions: () => Promise<ComputerUseStatus["permissions"] | undefined>;
  readonly workingAgents: () => number;
  readonly commandPids: () => readonly number[];
}

export const HOST_POST = {
  OPEN: "open",
  LINE: "line",
  STOP: "stop",
} as const;

export type HostPost =
  | {
      readonly kind: typeof HOST_POST.OPEN;
      readonly facts: HostFacts;
      readonly shell: ShellSlices;
      readonly online: boolean;
      readonly focused: boolean;
    }
  | {
      readonly kind: typeof HOST_POST.LINE;
      readonly window: HostWindowFacts;
    }
  | { readonly kind: typeof HOST_POST.STOP };
