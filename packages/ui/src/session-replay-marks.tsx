import type { ReactNode } from "react";

const UNMASK = "data-replay-unmask";

const MASK = "data-replay-mask";

export const REPLAY_PRIVATE = "replay-private";

export const REPLAY_MASKED = { [MASK]: "" } as const;

export const REPLAY_UNMASKED = { [UNMASK]: "" } as const;

const FIELD = `textarea, [contenteditable]:not([contenteditable="false"])`;

const PRIVATE = `.${REPLAY_PRIVATE}, title, pre, code, ${FIELD}`;

const EITHER_MARK = `[${UNMASK}], [${MASK}]`;

const MARKED_PRIVATE = `.${REPLAY_PRIVATE}, [${MASK}]`;

const IGNORED_INPUT = "ph-ignore-input";

export const REPLAY_LEFT_OUT = "ph-no-capture";

const WITHHELD = ".session-replay-withheld";

export function ignoredByReplay(input: HTMLInputElement | null): void {
  input?.classList.add(IGNORED_INPUT);
}

export function writeWithheldSheet(sheet: CSSStyleSheet, rules: string): void {
  sheet.replaceSync(`${WITHHELD} {}\n${rules}`);
}

export function opensWithheldSheet(css: string): boolean {
  return css.startsWith(WITHHELD);
}

export function ReplayUnmask({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <span className="contents" {...REPLAY_UNMASKED}>
      {children}
    </span>
  );
}

export function ReplayPrivate({ children }: { children: ReactNode }): React.JSX.Element {
  return <span className={`contents ${REPLAY_PRIVATE}`}>{children}</span>;
}

export function ReplayMask({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <span className="contents" {...{ [MASK]: "" }}>
      {children}
    </span>
  );
}

export function ReplayWords({
  unmasked,
  masked = false,
  privately = false,
  children,
}: {
  unmasked?: boolean | undefined;
  masked?: boolean | undefined;
  privately?: boolean | undefined;
  children: ReactNode;
}): React.JSX.Element {
  if (privately) return <ReplayPrivate>{children}</ReplayPrivate>;

  if (unmasked === true && !masked) return <ReplayUnmask>{children}</ReplayUnmask>;

  return masked ? <ReplayMask>{children}</ReplayMask> : <>{children}</>;
}

function hostOf(element: Element): Element | undefined {
  const root = element.getRootNode();

  return root instanceof ShadowRoot ? root.host : undefined;
}

export function showsInReplay(element: Element | null | undefined): boolean {
  if (element === null || element === undefined) return false;

  if (element.closest(PRIVATE) !== null) return false;

  if (element.closest(EITHER_MARK)?.hasAttribute(MASK) === true) return false;
  const host = hostOf(element);

  return host === undefined || showsInReplay(host);
}

export function placeholderShowsInReplay(element: Element | null | undefined): boolean {
  if (element === null || element === undefined) return false;
  const field = element.closest(FIELD) ?? element;

  if (field.matches(MARKED_PRIVATE)) return false;

  return showsInReplay(field.parentElement ?? hostOf(field));
}
