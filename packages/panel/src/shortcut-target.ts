import type { KeyedCommand } from "@repo/settings/shortcuts";
import { useKeptShown, whileKeptShown } from "@repo/ui";
import { useEffect, useLayoutEffect, useReducer, useRef, useSyncExternalStore } from "react";

export const SHORTCUT_SUBJECT = {
  TASK: "task",
  AGENT: "agent",
  TAB: "tab",
  LINK: "link",
  GITHUB_PAGE: "github-page",
  INBOX_ITEM: "inbox-item",
} as const;

type ShortcutSubjectKind = (typeof SHORTCUT_SUBJECT)[keyof typeof SHORTCUT_SUBJECT];

export const SHORTCUT_PLACE = {
  SIDEBAR_ROW: "sidebar-row",
  SIDE_PANEL_TAB: "side-panel-tab",
} as const;

type ShortcutPlace = (typeof SHORTCUT_PLACE)[keyof typeof SHORTCUT_PLACE];

export interface ShortcutSubject {
  readonly kind: ShortcutSubjectKind;
  readonly id: string;
  readonly place?: ShortcutPlace | undefined;
}

interface Target {
  readonly subject: ShortcutSubject;
  readonly commands: readonly KeyedCommand[];
}

const targets = new Set<Target>();

const listeners = new Set<() => void>();

let version = 0;

function changed(): void {
  version += 1;

  for (const listen of listeners) listen();
}

function subscribe(listen: () => void): () => void {
  listeners.add(listen);

  return () => {
    listeners.delete(listen);
  };
}

function heldOn(target: Target, subject: ShortcutSubject): boolean {
  const held = target.subject;

  if (held.kind !== subject.kind || held.id !== subject.id) return false;

  return held.place === undefined || held.place === subject.place;
}

export function shortcutSubject(kind: ShortcutSubjectKind, id: string): ShortcutSubject {
  return { kind, id };
}

export function placedSubject(subject: ShortcutSubject, place: ShortcutPlace): ShortcutSubject {
  return { ...subject, place };
}

export function shortcutActsOn(command: KeyedCommand, subject: ShortcutSubject): boolean {
  for (const target of targets) {
    if (target.commands.includes(command) && heldOn(target, subject)) return true;
  }

  return false;
}

function keysOn(subject: ShortcutSubject | undefined): string {
  if (subject === undefined) return "";
  const keys = new Set<KeyedCommand>();

  for (const target of targets) {
    if (!heldOn(target, subject)) continue;

    for (const command of target.commands) keys.add(command);
  }

  return [...keys].toSorted().join();
}

export function useShortcutTarget(
  subject: ShortcutSubject | undefined,
  commands: readonly KeyedCommand[],
): void {
  const kind = subject?.kind;
  const id = subject?.id;
  const place = subject?.place;
  const shown = useKeptShown();
  useLayoutEffect(() => {
    if (kind === undefined || id === undefined) return;
    const target: Target = { subject: { kind, id, place }, commands };

    return whileKeptShown(shown, () => {
      targets.add(target);
      changed();

      return () => {
        targets.delete(target);
        changed();
      };
    });
  }, [kind, id, place, commands, shown]);
}

export function useShortcutTargetOn(subject: ShortcutSubject | undefined): void {
  useSyncExternalStore(subscribe, () => keysOn(subject));
}

function subjectsOf(command: KeyedCommand): string {
  const held: string[] = [];

  for (const target of targets) {
    if (target.commands.includes(command)) held.push(target.subject.id);
  }

  return held.toSorted().join();
}

export function useShortcutTargetsOf(command: KeyedCommand): void {
  useSyncExternalStore(subscribe, () => subjectsOf(command));
}

interface Printed {
  readonly subject: ShortcutSubject;
  readonly held: boolean;
}

export function useKeyPrinted(command: KeyedCommand): (subject: ShortcutSubject) => void {
  const printed = useRef(new Map<string, Printed>());
  const [, redraw] = useReducer((draws: number) => draws + 1, 0);

  useEffect(() => {
    const stale = () => {
      for (const { subject, held } of printed.current.values()) {
        if (shortcutActsOn(command, subject) !== held) return true;
      }

      return false;
    };

    if (stale()) redraw();

    return subscribe(() => {
      if (stale()) redraw();
    });
  }, [command]);

  const drawing = new Map<string, Printed>();
  printed.current = drawing;

  return (subject) => {
    drawing.set(subject.id, { subject, held: shortcutActsOn(command, subject) });
  };
}

export function useShortcutTargets(): void {
  useSyncExternalStore(subscribe, () => version);
}
