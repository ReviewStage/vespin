import type { AppLinkInbox } from "@repo/features/app-links";
import type { Rollouts } from "@repo/features/rollouts";
import type { RunMode } from "@repo/host";
import type { AppFlavor } from "@repo/host/app-flavor";
import type { HostReporter } from "@repo/host/effect";
import type { BuildCommit } from "@repo/settings/update";
import type { MenuBarChange } from "../app-menu";

interface DesktopLaunch {
  readonly captureOutput: string | undefined;
  readonly profile: string;
  readonly captureMode: boolean;
  readonly fixtureMode: boolean;
  readonly scenario?: string;
}

export interface DesktopConfig {
  readonly stateRoot: string;
  readonly instance?: string;
  readonly runMode: RunMode;
  readonly appVersion: string;
  readonly commit?: BuildCommit;
  readonly packaged: boolean;
  readonly flavor: AppFlavor;
  readonly environment: NodeJS.ProcessEnv;
  readonly platform: NodeJS.Platform;
  readonly resourceDirectory: string;
  readonly hostedServiceBaseUrl: string;
  readonly rollouts: Rollouts;
  readonly launch: DesktopLaunch;
  readonly report: HostReporter["report"];
  readonly openExternal: (url: string) => Promise<void>;
  readonly quit: () => void;
  readonly showMenuBar: (change?: MenuBarChange) => void;
  readonly appLinks: AppLinkInbox;
}
