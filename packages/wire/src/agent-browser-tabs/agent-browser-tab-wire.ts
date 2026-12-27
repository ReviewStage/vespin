import { Schema as EffectSchema } from "effect";
import { countedNumber } from "../counted-number.js";
import { literalsReadingUnknown, readingUnknownAs } from "../lenient-read.js";
import { wireUuidSchema } from "../wire-uuid.js";

export const BROWSER_SHOWN_MAX_CHARS = 8_192;

export const BROWSER_CURSOR_KIND = { MOVE: "move", CLICK: "click", TYPE: "type" } as const;

export type BrowserCursorKind = (typeof BROWSER_CURSOR_KIND)[keyof typeof BROWSER_CURSOR_KIND];

export const AGENT_BROWSER_TAB_OPENER = {
  AGENT: "agent",
  MEMBER: "member",
} as const;

export type AgentBrowserTabOpener =
  (typeof AGENT_BROWSER_TAB_OPENER)[keyof typeof AGENT_BROWSER_TAB_OPENER];

const shownSchema = EffectSchema.String.check(EffectSchema.isMaxLength(BROWSER_SHOWN_MAX_CHARS));

const memberIdSchema = EffectSchema.String.check(EffectSchema.isNonEmpty());

const agentBrowserTabOpenedBySchema = EffectSchema.Union([
  EffectSchema.Struct({ kind: EffectSchema.Literal(AGENT_BROWSER_TAB_OPENER.AGENT) }),
  EffectSchema.Struct({
    kind: EffectSchema.Literal(AGENT_BROWSER_TAB_OPENER.MEMBER),
    userId: EffectSchema.NullOr(memberIdSchema),
  }),
]);

const agentBrowserTabDriverSchema = EffectSchema.Struct({
  userId: memberIdSchema,
  heldUntil: countedNumber,
});

const agentBrowserTabCursorSchema = EffectSchema.Struct({
  x: EffectSchema.Finite,
  y: EffectSchema.Finite,
  kind: literalsReadingUnknown(Object.values(BROWSER_CURSOR_KIND), BROWSER_CURSOR_KIND.MOVE),
  viewport: EffectSchema.Struct({ width: countedNumber, height: countedNumber }),
  at: countedNumber,
});

export type AgentBrowserTabCursor = typeof agentBrowserTabCursorSchema.Type;

const agentBrowserTabSchema = EffectSchema.Struct({
  id: wireUuidSchema,
  agentId: wireUuidSchema,
  address: shownSchema,
  title: shownSchema,
  openedBy: readingUnknownAs(agentBrowserTabOpenedBySchema, {
    kind: AGENT_BROWSER_TAB_OPENER.AGENT,
  }),
  driver: EffectSchema.NullOr(agentBrowserTabDriverSchema),
  createdAt: countedNumber,
  lastActedAt: countedNumber,
  cursor: EffectSchema.optionalKey(agentBrowserTabCursorSchema),
});

export type AgentBrowserTab = typeof agentBrowserTabSchema.Type;

export const agentBrowserTabLineSchema = EffectSchema.Struct({
  id: wireUuidSchema,
  agentId: wireUuidSchema,
  address: EffectSchema.String,
  title: EffectSchema.String,
  openedBy: literalsReadingUnknown(
    Object.values(AGENT_BROWSER_TAB_OPENER),
    AGENT_BROWSER_TAB_OPENER.AGENT,
  ),
  openedByUserId: EffectSchema.NullOr(EffectSchema.String),
  driverUserId: EffectSchema.NullOr(EffectSchema.String),
  heldUntil: EffectSchema.NullOr(countedNumber),
  createdAt: countedNumber,
  lastActedAt: countedNumber,
  cursorX: EffectSchema.NullOr(EffectSchema.Finite),
  cursorY: EffectSchema.NullOr(EffectSchema.Finite),
  cursorKind: EffectSchema.NullOr(
    literalsReadingUnknown(Object.values(BROWSER_CURSOR_KIND), BROWSER_CURSOR_KIND.MOVE),
  ),
  cursorViewportW: EffectSchema.NullOr(countedNumber),
  cursorViewportH: EffectSchema.NullOr(countedNumber),
  cursorAt: EffectSchema.NullOr(countedNumber),
});

export type AgentBrowserTabLine = typeof agentBrowserTabLineSchema.Type;

export const agentBrowserTabsAnswerSchema = EffectSchema.Struct({
  tabs: EffectSchema.Array(agentBrowserTabSchema),
});

export const agentBrowserTabOpenRequestSchema = EffectSchema.Struct({
  agentId: EffectSchema.String,
  address: EffectSchema.String,
});

export const agentBrowserTabAddressRequestSchema = EffectSchema.Struct({
  address: EffectSchema.String,
});

export const browserTabsPlaceSchema = EffectSchema.Union([
  EffectSchema.Struct({ taskId: EffectSchema.NonEmptyString }),
  EffectSchema.Struct({ agentId: EffectSchema.NonEmptyString }),
]);

export type BrowserTabsPlace = typeof browserTabsPlaceSchema.Type;

export const agentBrowserTabAnswerSchema = EffectSchema.Struct({ tab: agentBrowserTabSchema });
