export const SURFACE_FAMILY = {
  MESSAGES: "messages",
  TRANSCRIPTS: "transcripts",
  TASKS: "tasks",
  AUTOMATIONS: "automations",
  WORKSPACE: "workspace",
  REPOSITORIES: "repositories",
} as const;

type SurfaceFamily = (typeof SURFACE_FAMILY)[keyof typeof SURFACE_FAMILY];

export const SURFACE_KIND = {
  TRANSCRIPT: "transcript",
  CHAT: "chat",
  THREAD: "thread",
  THREADS: "threads",
  PINS: "pins",
  INBOX: "inbox",
  ASK: "ask",
  TASK: "task",
  COMMENTS: "comments",
  PAGE: "page",
  HISTORY: "history",
  SIDEBAR: "sidebar",
  PERSON: "person",
} as const;

export type SurfaceKind = (typeof SURFACE_KIND)[keyof typeof SURFACE_KIND];

export const SURFACE_SOURCE = {
  LOCAL: "local",
  NETWORK: "network",
  MIXED: "mixed",
} as const;

type SurfaceSource = (typeof SURFACE_SOURCE)[keyof typeof SURFACE_SOURCE];

export const SURFACE_PLACEHOLDER = {
  NONE: "none",
  SKELETON: "skeleton",
  SPINNER: "spinner",
} as const;

export type SurfacePlaceholder = (typeof SURFACE_PLACEHOLDER)[keyof typeof SURFACE_PLACEHOLDER];

export type DrawnPlaceholder = Exclude<SurfacePlaceholder, typeof SURFACE_PLACEHOLDER.NONE>;

export const SURFACE_PLATFORM = {
  DESKTOP: "desktop",
  WEB: "web",
  IOS: "ios",
} as const;

export type SurfacePlatform = (typeof SURFACE_PLATFORM)[keyof typeof SURFACE_PLATFORM];

export const SURFACE_OPEN_ATTRIBUTE = {
  FAMILY: "surface.family",
  KIND: "surface.kind",
  SOURCE: "surface.source",
  ROWS: "surface.rows",
  COLD: "surface.cold",
  SWITCH: "surface.switch",
  PLATFORM: "surface.platform",
  PLACEHOLDER: "surface.placeholder",
  VISITED: "surface.visited",
} as const;

export interface SurfaceOpenStart {
  readonly family: SurfaceFamily;
  readonly kind: SurfaceKind;
  readonly heldSome: boolean;
  readonly heldNewest: boolean;
  readonly visited: boolean;
  readonly switched: boolean;
}

export interface SurfaceOpenAttributes {
  readonly [SURFACE_OPEN_ATTRIBUTE.FAMILY]: SurfaceFamily;
  readonly [SURFACE_OPEN_ATTRIBUTE.KIND]: SurfaceKind;
  readonly [SURFACE_OPEN_ATTRIBUTE.SOURCE]: SurfaceSource;
  readonly [SURFACE_OPEN_ATTRIBUTE.ROWS]: number;
  readonly [SURFACE_OPEN_ATTRIBUTE.COLD]: boolean;
  readonly [SURFACE_OPEN_ATTRIBUTE.SWITCH]: boolean;
  readonly [SURFACE_OPEN_ATTRIBUTE.PLATFORM]: SurfacePlatform;
  readonly [SURFACE_OPEN_ATTRIBUTE.PLACEHOLDER]: SurfacePlaceholder;
  readonly [SURFACE_OPEN_ATTRIBUTE.VISITED]: boolean;
}

export interface SurfaceOpenDrawn {
  readonly rows: number;
  readonly cold: boolean;
  readonly platform: SurfacePlatform;
  readonly placeholder: SurfacePlaceholder;
}

export interface PlaceholderMarks {
  readonly drawnAt: Record<DrawnPlaceholder, number>;
}

const marksByKind = new Map<SurfaceKind, PlaceholderMarks>();

function surfaceSource(start: Pick<SurfaceOpenStart, "heldSome" | "heldNewest">) {
  if (start.heldNewest) return SURFACE_SOURCE.LOCAL;

  return start.heldSome ? SURFACE_SOURCE.MIXED : SURFACE_SOURCE.NETWORK;
}

export function surfaceOpenAttributes(
  start: SurfaceOpenStart,
  drawn: SurfaceOpenDrawn,
): SurfaceOpenAttributes {
  return {
    [SURFACE_OPEN_ATTRIBUTE.FAMILY]: start.family,
    [SURFACE_OPEN_ATTRIBUTE.KIND]: start.kind,
    [SURFACE_OPEN_ATTRIBUTE.SOURCE]: surfaceSource(start),
    [SURFACE_OPEN_ATTRIBUTE.ROWS]: drawn.rows,
    [SURFACE_OPEN_ATTRIBUTE.COLD]: drawn.cold,
    [SURFACE_OPEN_ATTRIBUTE.SWITCH]: start.switched,
    [SURFACE_OPEN_ATTRIBUTE.PLATFORM]: drawn.platform,
    [SURFACE_OPEN_ATTRIBUTE.PLACEHOLDER]: drawn.placeholder,
    [SURFACE_OPEN_ATTRIBUTE.VISITED]: start.visited,
  };
}

export function coldOpens(): (kind: SurfaceKind) => boolean {
  const opened = new Set<SurfaceKind>();

  return (kind) => {
    if (opened.has(kind)) return false;
    opened.add(kind);

    return true;
  };
}

export function visitedOpens(): (kind: SurfaceKind, subject: string) => boolean {
  const visited = new Map<SurfaceKind, Set<string>>();

  return (kind, subject) => {
    const subjects = visited.get(kind) ?? new Set<string>();
    visited.set(kind, subjects);
    const before = subjects.has(subject);
    subjects.add(subject);

    return before;
  };
}

export function surfacePlaceholderMarks(kind: SurfaceKind): PlaceholderMarks {
  const standing = marksByKind.get(kind);

  if (standing !== undefined) return standing;

  const marks: PlaceholderMarks = {
    drawnAt: {
      [SURFACE_PLACEHOLDER.SKELETON]: Number.NEGATIVE_INFINITY,
      [SURFACE_PLACEHOLDER.SPINNER]: Number.NEGATIVE_INFINITY,
    },
  };

  marksByKind.set(kind, marks);

  return marks;
}

export function markPlaceholderDrawn(marks: PlaceholderMarks, drawn: DrawnPlaceholder): void {
  marks.drawnAt[drawn] = performance.now();
}

export function placeholderDrawnWithin(
  kind: SurfaceKind,
  startedAt: number,
  endedAt: number,
): SurfacePlaceholder {
  const { drawnAt } = surfacePlaceholderMarks(kind);
  const within = (at: number) => at >= startedAt && at <= endedAt;

  if (within(drawnAt[SURFACE_PLACEHOLDER.SKELETON])) return SURFACE_PLACEHOLDER.SKELETON;

  return within(drawnAt[SURFACE_PLACEHOLDER.SPINNER])
    ? SURFACE_PLACEHOLDER.SPINNER
    : SURFACE_PLACEHOLDER.NONE;
}
