import type { ProductEventPropertiesFor, ProductSurfaceEventName } from "@repo/features/analytics";
import type { HandoffActivity } from "@repo/features/ios-system-activity";
import type { FramedPage } from "@repo/features/page-frame";
import type { StandingCall } from "@repo/features/voice-wire";
import type { CapturedScreen, ScreenRect } from "@repo/host/contract";
import {
  type AppCommand,
  COMMAND_KEY,
  type CommandKey,
  installBrowserChords,
  installCommandKey,
} from "@repo/settings/shortcuts";
import type { SessionReplayWord } from "./session-replay.js";
import type { OpenBrowserLive } from "./tasks/cloud-browser-live.js";

export type { OpenBrowserLive } from "./tasks/cloud-browser-live.js";

type AdminDashboardWay = { readonly href: string } | { readonly open: () => void };

export interface AppPlatform {
  copyText(words: string): Promise<void>;
  copyImage(png: Promise<string>): Promise<void>;
  copyRich(rich: {
    readonly html: string;
    readonly text: string;
    readonly png?: Promise<string> | undefined;
  }): Promise<void>;
  saveFile(file: { readonly name: string; readonly text: string }): Promise<boolean>;
  focusPanel(): void;
  pageFrameUrl(page: FramedPage): string;
  assetBase(): string;
  commandKey?: CommandKey;
  browserTab?: true;
  onMenuCommand(listener: (command: AppCommand) => void): () => void;
  onSwipeCommand(listener: (command: AppCommand) => void): () => void;
  recordSurfaceEvent<Name extends ProductSurfaceEventName>(
    name: Name,
    properties: ProductEventPropertiesFor<Name>,
  ): void;
  openGitHub(url: string): void;
  openWeb(url: string): void;
  openInTab?(link: string): void;
  openBrowserLive: OpenBrowserLive;
  adminDashboard(): AdminDashboardWay;
  applySessionReplay(bootstrap: SessionReplayWord): void;
  macAppLink?(): string;
  iosAppLink?(address: string): string | undefined;
  unsavedWork?(ask: ((leave: () => void) => void) | undefined): void;
  unsavedDescriptionWords?(unsaved: boolean): void;
  menuOffers?(commands: readonly AppCommand[]): void;
  handoff?(activity: HandoffActivity | null): void;
  voiceCall?(call: StandingCall | null): void;
  markSharing?(sharing: boolean): void;
  openScreenRecordingSettings?(): void;
  sharedWindowName?(): string | undefined;
  stopImpersonating?(memberId: string): Promise<string | undefined>;
  askForNotifications?(): void;
  captureScreen?(rect: ScreenRect): Promise<CapturedScreen>;
  readDroppedFile?(file: File): Promise<File | undefined>;
}

let installed: AppPlatform | undefined;

export function installAppPlatform(platform: AppPlatform): () => void {
  installed = platform;
  const restoreCommandKey = installCommandKey(platform.commandKey ?? COMMAND_KEY.META);
  const restoreBrowserChords = installBrowserChords(platform.browserTab === true);

  return () => {
    if (installed !== platform) return;
    installed = undefined;
    restoreCommandKey();
    restoreBrowserChords();
  };
}

export function appPlatform(): AppPlatform {
  if (installed === undefined) throw new Error("No app platform is installed in this window.");

  return installed;
}

export function droppedFileReader(): AppPlatform["readDroppedFile"] {
  return installed?.readDroppedFile;
}

export function opensTabs(): boolean {
  return installed?.openInTab !== undefined;
}

export function browserOnMac(): boolean {
  return installed?.browserTab === true && installed.macAppLink !== undefined;
}

export function assetUrl(path: string): string {
  return new URL(path, appPlatform().assetBase()).href;
}
