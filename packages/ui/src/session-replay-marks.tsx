import type { ReactNode } from "react";

export const REPLAY_PRIVATE = "ph-mask";

export const REPLAY_LEFT_OUT = "ph-no-capture";

export const REPLAY_IGNORED_INPUT = "ph-ignore-input";

const WITHHELD = ".session-replay-withheld";

export function ignoredByReplay(input: HTMLInputElement | null): void {
  input?.classList.add(REPLAY_IGNORED_INPUT);
}

export function writeWithheldSheet(sheet: CSSStyleSheet, rules: string): void {
  sheet.replaceSync(`${WITHHELD} {}\n${rules}`);
}

export function opensWithheldSheet(css: string): boolean {
  return css.startsWith(WITHHELD);
}

export function ReplayPrivate({ children }: { children: ReactNode }): React.JSX.Element {
  return <span className={`contents ${REPLAY_PRIVATE}`}>{children}</span>;
}

export function ReplayWords({
  masked = false,
  children,
}: {
  masked?: boolean | undefined;
  children: ReactNode;
}): React.JSX.Element {
  return masked ? <ReplayPrivate>{children}</ReplayPrivate> : <>{children}</>;
}
