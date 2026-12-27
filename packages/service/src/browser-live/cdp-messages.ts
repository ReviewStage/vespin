import { readEither } from "@repo/wire/effect";
import { Schema } from "effect";
import { EXCESS_KEYS } from "../core.js";

export const CDP_METHOD = {
  SCREENCAST_FRAME: "Page.screencastFrame",
  TARGET_INFO_CHANGED: "Target.targetInfoChanged",
  TARGET_DESTROYED: "Target.targetDestroyed",
  DETACHED: "Target.detachedFromTarget",
  STARTED_LOADING: "Page.frameStartedLoading",
  STOPPED_LOADING: "Page.frameStoppedLoading",
  MOUSE: "Input.dispatchMouseEvent",
  KEY: "Input.dispatchKeyEvent",
  INSERT_TEXT: "Input.insertText",
  NAVIGATE: "Page.navigate",
  RELOAD: "Page.reload",
  HISTORY: "Page.getNavigationHistory",
  HISTORY_ENTRY: "Page.navigateToHistoryEntry",
  SET_DEVICE_METRICS: "Emulation.setDeviceMetricsOverride",
  CLEAR_DEVICE_METRICS: "Emulation.clearDeviceMetricsOverride",
} as const;

export const cdpReader = <S extends Schema.ConstraintDecoder<unknown>>(schema: S) =>
  readEither(schema, { excess: EXCESS_KEYS.DROP });

export const readFrame = cdpReader(
  Schema.Struct({
    data: Schema.String,
    sessionId: Schema.Number,
    metadata: Schema.Struct({ deviceWidth: Schema.Number, deviceHeight: Schema.Number }),
  }),
);

export const readTargetInfo = cdpReader(
  Schema.Struct({
    targetInfo: Schema.Struct({
      targetId: Schema.String,
      url: Schema.String,
      title: Schema.String,
    }),
  }),
);

export const readTargetId = cdpReader(Schema.Struct({ targetId: Schema.String }));

export const readFrameId = cdpReader(Schema.Struct({ frameId: Schema.String }));

export const readSessionId = cdpReader(Schema.Struct({ sessionId: Schema.String }));

export const readDesktopWindows = cdpReader(Schema.Struct({ empty: Schema.Boolean }));

export const readHistory = cdpReader(
  Schema.Struct({
    currentIndex: Schema.Number,
    entries: Schema.Array(Schema.Struct({ id: Schema.Number })),
  }),
);
