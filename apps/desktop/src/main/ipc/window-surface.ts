import {
  PRODUCT_EVENT,
  PRODUCT_PERMISSION_RESULT,
  type ProductEventPropertiesFor,
  type ProductPermissionResult,
  type ProductSurfaceEventName,
  productEventFromWire,
  type RecordProductEvent,
} from "@repo/features/analytics";
import type { FeedbackResult, FeedbackSubmission } from "@repo/features/feedback";
import type { HandoffActivity } from "@repo/features/ios-system-activity";
import type { SharePick, StandingCall, VoiceCallPress } from "@repo/features/voice-wire";
import { actPortFor, type PlatformActProcedures } from "@repo/host/act-port";
import {
  type CapturedScreen,
  CONTACT_MAILTO,
  type ScreenRect,
  WINDOW_SURFACE_ACT_KIND,
} from "@repo/host/contract";
import { GUIDED_PERMISSION_PANE, type GuidedPermission } from "@repo/settings/mac-permissions";
import {
  MICROPHONE_STATUS,
  type MicrophoneRoute,
  type MicrophoneStatus,
} from "@repo/settings/microphone";
import type { AppCommand } from "@repo/settings/shortcuts";
import { Effect } from "effect";
import type { WebContents } from "electron";
import type { ReportHandlers } from "../bridge-host";
import type { MicrophoneRouteWatch } from "../native/microphone-route";
import type { NotificationPrompt } from "../window/notification-prompt";
import type { PanelManager } from "../window/panel-manager";
import type { PermissionGuideWindow } from "../window/permission-guide-window";

const MICROPHONE_STATUS_COUNTED_AS = {
  [MICROPHONE_STATUS.GRANTED]: PRODUCT_PERMISSION_RESULT.GRANTED,
  [MICROPHONE_STATUS.DENIED]: PRODUCT_PERMISSION_RESULT.DENIED,
  [MICROPHONE_STATUS.NOT_DETERMINED]: undefined,
  [MICROPHONE_STATUS.RESTRICTED]: undefined,
  [MICROPHONE_STATUS.UNKNOWN]: undefined,
} satisfies Record<MicrophoneStatus, ProductPermissionResult | undefined>;

interface WindowSurfaceDependencies {
  panels: Pick<PanelManager, "displayIdFor" | "focusIfExpanded">;
  requestMicrophone: () => Promise<MicrophoneStatus>;
  watchMicrophoneUntilActive: (onGranted: () => void) => void;
  microphoneRoute: () => MicrophoneRoute | undefined;
  microphoneRouteWatcher: () => MicrophoneRouteWatch | undefined;
  recordProductEvent: RecordProductEvent;
  openExternal: (url: string) => Promise<void>;
  openLoginItems: () => Promise<void>;
  copyText: (words: string) => void;
  copyImage: (png: string) => boolean;
  copyRich: (rich: { readonly html: string; readonly text: string; readonly png?: string }) => void;
  saveFile: (sender: WebContents, name: string, text: string) => Promise<boolean>;
  captureScreen: (sender: WebContents, rect: ScreenRect) => Promise<CapturedScreen | undefined>;
  deliverFeedback: (submission: FeedbackSubmission) => Effect.Effect<FeedbackResult>;
  tellUnsavedWork: (sender: WebContents, holding: boolean) => void;
  tellMenuOffers: (sender: WebContents, commands: readonly AppCommand[]) => void;
  tellHandoff: (sender: WebContents, activity: HandoffActivity | null) => void;
  tellVoiceCall: (sender: WebContents, call: StandingCall | null) => void;
  pressVoiceCall: (sender: WebContents, press: VoiceCallPress) => boolean;
  pickShare: (sender: WebContents, pick: SharePick) => boolean;
  permissionGuide: Pick<
    PermissionGuideWindow,
    "open" | "close" | "drag" | "fit" | "art" | "paneOpened" | "paneLeft"
  >;
  notificationPrompt: Pick<NotificationPrompt, "ask">;
  resetStaleGrant: (permission: GuidedPermission) => Promise<void>;
  notificationSettingsUrl: () => string;
}

type WindowSurfaceActKind = (typeof WINDOW_SURFACE_ACT_KIND)[keyof typeof WINDOW_SURFACE_ACT_KIND];

const surfacePort = actPortFor<WebContents>();

export function windowSurfaceProcedures(
  dependencies: WindowSurfaceDependencies,
): Pick<PlatformActProcedures<WebContents>, WindowSurfaceActKind> {
  const { panels } = dependencies;

  return {
    [WINDOW_SURFACE_ACT_KIND.WINDOW_FOCUS_PANEL]: surfacePort[
      WINDOW_SURFACE_ACT_KIND.WINDOW_FOCUS_PANEL
    ].effect(function* ({ context, errors }) {
      const { actor } = context;
      const displayId = actor.panel ? panels.displayIdFor(actor.sender) : undefined;

      if (displayId === undefined) return yield* Effect.fail(errors.REFUSED());
      panels.focusIfExpanded(displayId);
    }),
    [WINDOW_SURFACE_ACT_KIND.MICROPHONE_REQUEST]: surfacePort[
      WINDOW_SURFACE_ACT_KIND.MICROPHONE_REQUEST
    ].handler(async () => {
      const status = await dependencies.requestMicrophone();
      const counted = MICROPHONE_STATUS_COUNTED_AS[status];

      if (counted) {
        dependencies.recordProductEvent(PRODUCT_EVENT.VOICE_PERMISSION, {
          permission_result: counted,
        });
      }

      return status;
    }),
    [WINDOW_SURFACE_ACT_KIND.MICROPHONE_ROUTE]: surfacePort[
      WINDOW_SURFACE_ACT_KIND.MICROPHONE_ROUTE
    ].handler(() => {
      dependencies.microphoneRouteWatcher()?.probe();

      return dependencies.microphoneRoute();
    }),
    [WINDOW_SURFACE_ACT_KIND.MICROPHONE_OPEN_SETTINGS]: surfacePort[
      WINDOW_SURFACE_ACT_KIND.MICROPHONE_OPEN_SETTINGS
    ].handler(async ({ context }) => {
      const { actor } = context;
      const displayId = actor.panel ? panels.displayIdFor(actor.sender) : undefined;

      await dependencies.openExternal(
        "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone",
      );
      dependencies.watchMicrophoneUntilActive(() => {
        if (displayId !== undefined) panels.focusIfExpanded(displayId);
      });
    }),
    [WINDOW_SURFACE_ACT_KIND.NOTIFICATIONS_OPEN_SETTINGS]: surfacePort[
      WINDOW_SURFACE_ACT_KIND.NOTIFICATIONS_OPEN_SETTINGS
    ].handler(() => {
      dependencies.permissionGuide.paneLeft();

      return dependencies.openExternal(dependencies.notificationSettingsUrl());
    }),
    [WINDOW_SURFACE_ACT_KIND.NOTIFICATIONS_REQUEST]: surfacePort[
      WINDOW_SURFACE_ACT_KIND.NOTIFICATIONS_REQUEST
    ].handler(() => dependencies.notificationPrompt.ask()),
    [WINDOW_SURFACE_ACT_KIND.PERMISSION_GUIDE_OPEN]: surfacePort[
      WINDOW_SURFACE_ACT_KIND.PERMISSION_GUIDE_OPEN
    ].handler(async ({ input }) => {
      await dependencies.resetStaleGrant(input.permission);

      return dependencies.permissionGuide.open(input.permission);
    }),
    [WINDOW_SURFACE_ACT_KIND.PERMISSION_GUIDE_CLOSE]: surfacePort[
      WINDOW_SURFACE_ACT_KIND.PERMISSION_GUIDE_CLOSE
    ].handler(() => dependencies.permissionGuide.close()),
    [WINDOW_SURFACE_ACT_KIND.PERMISSION_GUIDE_DRAG]: surfacePort[
      WINDOW_SURFACE_ACT_KIND.PERMISSION_GUIDE_DRAG
    ].handler(({ context, errors }) => {
      if (!dependencies.permissionGuide.drag(context.actor.sender)) throw errors.REFUSED();
    }),
    [WINDOW_SURFACE_ACT_KIND.PERMISSION_GUIDE_FIT]: surfacePort[
      WINDOW_SURFACE_ACT_KIND.PERMISSION_GUIDE_FIT
    ].handler(({ input, context, errors }) => {
      if (!dependencies.permissionGuide.fit(context.actor.sender, input.height)) {
        throw errors.REFUSED();
      }
    }),
    [WINDOW_SURFACE_ACT_KIND.PERMISSION_PANE_OPEN]: surfacePort[
      WINDOW_SURFACE_ACT_KIND.PERMISSION_PANE_OPEN
    ].handler(({ input }) => {
      dependencies.permissionGuide.paneOpened(input.permission);

      return dependencies.openExternal(GUIDED_PERMISSION_PANE[input.permission]);
    }),
    [WINDOW_SURFACE_ACT_KIND.PERMISSION_ART]: surfacePort[
      WINDOW_SURFACE_ACT_KIND.PERMISSION_ART
    ].handler(() => dependencies.permissionGuide.art()),
    [WINDOW_SURFACE_ACT_KIND.LOGIN_ITEMS_OPEN_SETTINGS]: surfacePort[
      WINDOW_SURFACE_ACT_KIND.LOGIN_ITEMS_OPEN_SETTINGS
    ].handler(() => dependencies.openLoginItems()),
    [WINDOW_SURFACE_ACT_KIND.CONTACT_EMAIL]: surfacePort[
      WINDOW_SURFACE_ACT_KIND.CONTACT_EMAIL
    ].handler(() => dependencies.openExternal(CONTACT_MAILTO)),
    [WINDOW_SURFACE_ACT_KIND.WINDOW_COPY_TEXT]: surfacePort[
      WINDOW_SURFACE_ACT_KIND.WINDOW_COPY_TEXT
    ].handler(({ input }) => dependencies.copyText(input.words)),
    [WINDOW_SURFACE_ACT_KIND.WINDOW_COPY_IMAGE]: surfacePort[
      WINDOW_SURFACE_ACT_KIND.WINDOW_COPY_IMAGE
    ].handler(({ input, errors }) => {
      if (!dependencies.copyImage(input.png)) throw errors.REFUSED();
    }),
    [WINDOW_SURFACE_ACT_KIND.WINDOW_COPY_RICH]: surfacePort[
      WINDOW_SURFACE_ACT_KIND.WINDOW_COPY_RICH
    ].handler(({ input }) => dependencies.copyRich(input)),
    [WINDOW_SURFACE_ACT_KIND.WINDOW_SAVE_FILE]: surfacePort[
      WINDOW_SURFACE_ACT_KIND.WINDOW_SAVE_FILE
    ].handler(async ({ input, context, errors }) => {
      if (!context.actor.panel) throw errors.REFUSED();

      return dependencies.saveFile(context.actor.sender, input.name, input.text);
    }),
    [WINDOW_SURFACE_ACT_KIND.WINDOW_CAPTURE_SCREEN]: surfacePort[
      WINDOW_SURFACE_ACT_KIND.WINDOW_CAPTURE_SCREEN
    ].handler(async ({ input, context, errors }) => {
      if (!context.actor.panel) throw errors.REFUSED();
      const captured = await dependencies.captureScreen(context.actor.sender, input.rect);

      if (captured === undefined) throw errors.REFUSED();

      return captured;
    }),
    [WINDOW_SURFACE_ACT_KIND.WINDOW_UNSAVED_WORK]: surfacePort[
      WINDOW_SURFACE_ACT_KIND.WINDOW_UNSAVED_WORK
    ].handler(({ input, context, errors }) => {
      if (!context.actor.panel) throw errors.REFUSED();
      dependencies.tellUnsavedWork(context.actor.sender, input.holding);
    }),
    [WINDOW_SURFACE_ACT_KIND.WINDOW_MENU_OFFERS]: surfacePort[
      WINDOW_SURFACE_ACT_KIND.WINDOW_MENU_OFFERS
    ].handler(({ input, context, errors }) => {
      if (!context.actor.panel) throw errors.REFUSED();
      dependencies.tellMenuOffers(context.actor.sender, input.commands);
    }),
    [WINDOW_SURFACE_ACT_KIND.WINDOW_HANDOFF]: surfacePort[
      WINDOW_SURFACE_ACT_KIND.WINDOW_HANDOFF
    ].handler(({ input, context, errors }) => {
      if (!context.actor.panel) throw errors.REFUSED();
      dependencies.tellHandoff(context.actor.sender, input.activity);
    }),
    [WINDOW_SURFACE_ACT_KIND.WINDOW_VOICE_CALL]: surfacePort[
      WINDOW_SURFACE_ACT_KIND.WINDOW_VOICE_CALL
    ].handler(({ input, context, errors }) => {
      if (!context.actor.panel) throw errors.REFUSED();
      dependencies.tellVoiceCall(context.actor.sender, input.call);
    }),
    [WINDOW_SURFACE_ACT_KIND.VOICE_CALL_PRESS]: surfacePort[
      WINDOW_SURFACE_ACT_KIND.VOICE_CALL_PRESS
    ].handler(({ input, context, errors }) => {
      if (!dependencies.pressVoiceCall(context.actor.sender, input.press)) throw errors.REFUSED();
    }),
    [WINDOW_SURFACE_ACT_KIND.WINDOW_SHARE_PICK]: surfacePort[
      WINDOW_SURFACE_ACT_KIND.WINDOW_SHARE_PICK
    ].handler(({ input, context, errors }) => {
      if (!context.actor.panel || !dependencies.pickShare(context.actor.sender, input)) {
        throw errors.REFUSED();
      }
    }),
    [WINDOW_SURFACE_ACT_KIND.FEEDBACK_SEND]: surfacePort[
      WINDOW_SURFACE_ACT_KIND.FEEDBACK_SEND
    ].effect(function* ({ input }) {
      return yield* dependencies.deliverFeedback(input.submission);
    }),
  };
}

export function windowSurfaceReports(
  dependencies: Pick<WindowSurfaceDependencies, "recordProductEvent">,
): Pick<ReportHandlers, "recordSurfaceEvent"> {
  return {
    recordSurfaceEvent(_context, name, properties) {
      const read = productEventFromWire({ name, at: Date.now(), properties: properties ?? {} });

      if (!read) return;
      dependencies.recordProductEvent(
        name,
        // SAFETY: the reader above rebuilt these from this event's own
        // allowlist, which is exactly the shape the name declares.
        read.properties as ProductEventPropertiesFor<ProductSurfaceEventName>,
      );
    },
  };
}
