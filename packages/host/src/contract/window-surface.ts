import { DESCRIPTION_MARKDOWN_MAX_CHARS } from "@repo/features/description-markdown";
import { type FeedbackSubmission, feedbackSubmission } from "@repo/features/feedback";
import { handoffActivitySchema } from "@repo/features/ios-system-activity";
import {
  sharePickSchema,
  standingCallSchema,
  voiceCallPressSchema,
} from "@repo/features/voice-wire";
import { GUIDED_PERMISSIONS, MAC_PERMISSION } from "@repo/settings/mac-permissions";
import {
  LID_STATE,
  MICROPHONE_STATUS,
  MICROPHONE_TRANSPORT,
  type MicrophoneRoute,
} from "@repo/settings/microphone";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import type { UnparsedWireValue } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import { actProcedure, exactInput } from "./base.js";
import { WINDOW_SURFACE_ACT_KIND } from "./kinds.js";

export const CONTACT_MAILTO = "mailto:founders@vespin.dev";

const FILE_TEXT_MAX_CHARS = 1024 * 1024;

const COPIED_PNG_MAX_CHARS = 64 * 1024 * 1024;

const pngBase64 = EffectSchema.String.check(
  EffectSchema.makeFilter((value) => value.length > 0),
  EffectSchema.isMaxLength(COPIED_PNG_MAX_CHARS),
  EffectSchema.isPattern(/^[A-Za-z0-9+/]+={0,2}$/u),
);

const SCREEN_JPEG_MAX_CHARS = 1024 * 1024;

const screenRectSchema = EffectSchema.Struct({
  x: EffectSchema.Finite,
  y: EffectSchema.Finite,
  width: EffectSchema.Finite.check(EffectSchema.isGreaterThan(0)),
  height: EffectSchema.Finite.check(EffectSchema.isGreaterThan(0)),
});

const capturedScreenSchema = EffectSchema.Struct({
  jpeg: EffectSchema.String.check(EffectSchema.isMaxLength(SCREEN_JPEG_MAX_CHARS)),
  capturedAt: EffectSchema.Finite,
});

export type ScreenRect = typeof screenRectSchema.Type;

export type CapturedScreen = typeof capturedScreenSchema.Type;

const textUpTo = (max: number) => EffectSchema.String.check(EffectSchema.isMaxLength(max));

const savedFileName = EffectSchema.String.check(
  EffectSchema.makeFilter((value) => value.trim().length > 0),
  EffectSchema.isMaxLength(255),
  EffectSchema.isPattern(/^[^/\\]+$/u),
);

const feedbackSubmissionSchema = EffectSchema.declare(
  (value): value is FeedbackSubmission =>
    // SAFETY: a payload crosses the port as a structured-clone value, which the reader reads whole.
    feedbackSubmission(value as UnparsedWireValue) !== undefined,
);

const microphoneRouteSchema: EffectSchema.Codec<MicrophoneRoute> = EffectSchema.Struct({
  defaultTransport: EffectSchema.Literals(Object.values(MICROPHONE_TRANSPORT)),
  lid: EffectSchema.Literals(Object.values(LID_STATE)),
  builtInName: EffectSchema.optionalKey(EffectSchema.String),
});

const permissionArtSchema = EffectSchema.Struct({
  appIcon: EffectSchema.String,
  symbols: EffectSchema.Record(
    EffectSchema.Literals(Object.values(MAC_PERMISSION)),
    EffectSchema.String,
  ),
});

const feedbackResultSchema = EffectSchema.Struct({
  delivered: EffectSchema.Boolean,
  reason: EffectSchema.optionalKey(EffectSchema.String),
});

export const windowSurfaceActsContract = {
  [WINDOW_SURFACE_ACT_KIND.MICROPHONE_REQUEST]: actProcedure(
    "Could not ask for the microphone on this system.",
  )
    .input(exactInput(EffectSchema.Undefined))
    .output(EffectSchema.Literals(Object.values(MICROPHONE_STATUS))),
  [WINDOW_SURFACE_ACT_KIND.MICROPHONE_ROUTE]: actProcedure(
    "Could not read the microphone route on this system.",
  )
    .input(exactInput(EffectSchema.Undefined))
    .output(EffectSchema.UndefinedOr(microphoneRouteSchema)),
  [WINDOW_SURFACE_ACT_KIND.MICROPHONE_OPEN_SETTINGS]: actProcedure(
    "Could not open the microphone privacy settings.",
  )
    .input(exactInput(EffectSchema.Undefined))
    .output(EffectSchema.Void),
  [WINDOW_SURFACE_ACT_KIND.NOTIFICATIONS_OPEN_SETTINGS]: actProcedure(
    "Could not open the notification settings.",
  )
    .input(exactInput(EffectSchema.Undefined))
    .output(EffectSchema.Void),
  [WINDOW_SURFACE_ACT_KIND.NOTIFICATIONS_REQUEST]: actProcedure(
    "Could not ask macOS for notifications.",
  )
    .input(exactInput(EffectSchema.Undefined))
    .output(EffectSchema.Void),
  [WINDOW_SURFACE_ACT_KIND.PERMISSION_GUIDE_OPEN]: actProcedure(
    "Could not open System Settings for that permission.",
  )
    .input(
      exactInput(EffectSchema.Struct({ permission: EffectSchema.Literals(GUIDED_PERMISSIONS) })),
    )
    .output(EffectSchema.Void),
  [WINDOW_SURFACE_ACT_KIND.PERMISSION_GUIDE_CLOSE]: actProcedure("Could not close the guide.")
    .input(exactInput(EffectSchema.Undefined))
    .output(EffectSchema.Void),
  [WINDOW_SURFACE_ACT_KIND.PERMISSION_GUIDE_DRAG]: actProcedure("Could not start the drag.")
    .input(exactInput(EffectSchema.Undefined))
    .output(EffectSchema.Void),
  [WINDOW_SURFACE_ACT_KIND.PERMISSION_GUIDE_FIT]: actProcedure("Could not size the guide.")
    .input(exactInput(EffectSchema.Struct({ height: EffectSchema.Finite })))
    .output(EffectSchema.Void),
  [WINDOW_SURFACE_ACT_KIND.PERMISSION_PANE_OPEN]: actProcedure(
    "Could not open System Settings for that permission.",
  )
    .input(
      exactInput(EffectSchema.Struct({ permission: EffectSchema.Literals(GUIDED_PERMISSIONS) })),
    )
    .output(EffectSchema.Void),
  [WINDOW_SURFACE_ACT_KIND.PERMISSION_ART]: actProcedure("Could not read the permission icons.")
    .input(exactInput(EffectSchema.Undefined))
    .output(permissionArtSchema),
  [WINDOW_SURFACE_ACT_KIND.LOGIN_ITEMS_OPEN_SETTINGS]: actProcedure(
    "Could not open the login items settings.",
  )
    .input(exactInput(EffectSchema.Undefined))
    .output(EffectSchema.Void),
  [WINDOW_SURFACE_ACT_KIND.CONTACT_EMAIL]: actProcedure(
    "Could not open a new email on this system.",
  )
    .input(exactInput(EffectSchema.Undefined))
    .output(EffectSchema.Void),
  [WINDOW_SURFACE_ACT_KIND.WINDOW_FOCUS_PANEL]: actProcedure(
    "Could not focus the panel on this system.",
  )
    .input(exactInput(EffectSchema.Undefined))
    .output(EffectSchema.Void),
  [WINDOW_SURFACE_ACT_KIND.WINDOW_COPY_TEXT]: actProcedure(
    "Could not copy that to the clipboard on this system.",
  )
    .input(
      exactInput(
        EffectSchema.Struct({
          words: textUpTo(Math.max(DESCRIPTION_MARKDOWN_MAX_CHARS, FILE_TEXT_MAX_CHARS)),
        }),
      ),
    )
    .output(EffectSchema.Void),
  [WINDOW_SURFACE_ACT_KIND.WINDOW_COPY_IMAGE]: actProcedure(
    "Could not copy that picture to the clipboard on this system.",
  )
    .input(exactInput(EffectSchema.Struct({ png: pngBase64 })))
    .output(EffectSchema.Void),
  [WINDOW_SURFACE_ACT_KIND.WINDOW_COPY_RICH]: actProcedure(
    "Could not copy that to the clipboard on this system.",
  )
    .input(
      exactInput(
        EffectSchema.Struct({
          html: textUpTo(FILE_TEXT_MAX_CHARS),
          text: textUpTo(FILE_TEXT_MAX_CHARS),
          png: EffectSchema.optionalKey(pngBase64),
        }),
      ),
    )
    .output(EffectSchema.Void),
  [WINDOW_SURFACE_ACT_KIND.WINDOW_SAVE_FILE]: actProcedure(
    "Could not save that file on this system.",
  )
    .input(
      exactInput(EffectSchema.Struct({ name: savedFileName, text: textUpTo(FILE_TEXT_MAX_CHARS) })),
    )
    .output(EffectSchema.Boolean),
  [WINDOW_SURFACE_ACT_KIND.WINDOW_CAPTURE_SCREEN]: actProcedure(
    "Could not capture the screen on this system.",
  )
    .input(exactInput(EffectSchema.Struct({ rect: screenRectSchema })))
    .output(capturedScreenSchema),
  [WINDOW_SURFACE_ACT_KIND.WINDOW_UNSAVED_WORK]: actProcedure(
    "Could not tell this system about unsaved work.",
  )
    .input(exactInput(EffectSchema.Struct({ holding: EffectSchema.Boolean })))
    .output(EffectSchema.Void),
  [WINDOW_SURFACE_ACT_KIND.WINDOW_MENU_OFFERS]: actProcedure(
    "Could not tell the menu bar what this window offers.",
  )
    .input(
      exactInput(
        EffectSchema.Struct({
          commands: EffectSchema.Array(EffectSchema.Literals(Object.values(APP_COMMAND))),
        }),
      ),
    )
    .output(EffectSchema.Void),
  [WINDOW_SURFACE_ACT_KIND.WINDOW_HANDOFF]: actProcedure(
    "Could not tell the Mac what this window shows.",
  )
    .input(
      exactInput(
        EffectSchema.Struct({
          activity: EffectSchema.NullOr(handoffActivitySchema),
        }),
      ),
    )
    .output(EffectSchema.Void),
  [WINDOW_SURFACE_ACT_KIND.WINDOW_VOICE_CALL]: actProcedure(
    "Could not tell the Mac about this window's call.",
  )
    .input(exactInput(EffectSchema.Struct({ call: EffectSchema.NullOr(standingCallSchema) })))
    .output(EffectSchema.Void),
  [WINDOW_SURFACE_ACT_KIND.VOICE_CALL_PRESS]: actProcedure("Could not reach the call.")
    .input(exactInput(EffectSchema.Struct({ press: voiceCallPressSchema })))
    .output(EffectSchema.Void),
  [WINDOW_SURFACE_ACT_KIND.WINDOW_SHARE_PICK]: actProcedure("Could not share that window.")
    .input(exactInput(sharePickSchema))
    .output(EffectSchema.Void),
  [WINDOW_SURFACE_ACT_KIND.FEEDBACK_SEND]: actProcedure("Could not send that on this system.")
    .input(exactInput(EffectSchema.Struct({ submission: feedbackSubmissionSchema })))
    .output(feedbackResultSchema),
};
