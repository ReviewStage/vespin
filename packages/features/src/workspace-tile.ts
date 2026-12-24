import { NEW_WORKSPACE_WORDS } from "./workspace-settings-words.js";

const IDENTITY_HUE_COUNT = 6;

let characters: Intl.Segmenter | undefined;

export const WORKSPACE_SWITCHER_WORDS = {
  MENU: "Workspaces",
  HEAD_MENU: "Workspace",
  UNREAD: "Your workspace",
  NEW_WORKSPACE: NEW_WORKSPACE_WORDS.TITLE,
  WORKSPACE_SETTINGS: "Workspace settings",
  INVITE_PEOPLE: NEW_WORKSPACE_WORDS.INVITE,
  ADMIN: "Admin",
  PERSONAL: "Personal workspace",
  WAITING_ELSEWHERE: "Waiting in another workspace",
} as const;

const LINE_JOIN = " · ";

function waitingWords(count: number): string {
  return `${count} waiting`;
}

export function identityHue(id: string): number {
  let hash = 0;

  for (const character of id) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;

  return (hash % IDENTITY_HUE_COUNT) + 1;
}

export function identityLetter(name: string): string {
  characters ??= new Intl.Segmenter(undefined, { granularity: "grapheme" });
  const [first] = characters.segment(name.trim());

  return first === undefined ? "" : first.segment.toUpperCase();
}

const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;
const PICTOGRAPH = /\p{Extended_Pictographic}|\p{Regional_Indicator}/u;
const NAME_SUFFIX = /^(?:jr|sr|ii|iii|iv|vi|phd|md|esq)\.?$/i;

export function identityInitials(name: string): string {
  const lead = identityLetter(name);

  if (PICTOGRAPH.test(lead) && !LETTER_OR_DIGIT.test(lead)) return lead;

  const initials = name
    .trim()
    .split(/\s+/)
    .filter((word, at, words) => at === 0 || at < words.length - 1 || !NAME_SUFFIX.test(word))
    .flatMap((word) => {
      const start = word.search(LETTER_OR_DIGIT);

      return start === -1 ? [] : [identityLetter(word.slice(start))];
    });

  const [first = lead] = initials;

  return initials.length > 1 ? `${first}${initials.at(-1)}` : first;
}

export function workspaceSharedWords(
  count: number | undefined,
  personal: boolean,
): string | undefined {
  if (count === undefined) return undefined;

  if (count <= 1) return personal ? WORKSPACE_SWITCHER_WORDS.PERSONAL : "1 member";

  return `${count} members`;
}

export interface WaitingInOthers {
  readonly counts: readonly number[];
  readonly elsewhere: boolean;
}

export function waitingInOthers(
  ids: readonly string[],
  chosenId: string,
  totalOf: (id: string) => number,
): WaitingInOthers {
  const counts = ids.map((id) => (id === chosenId ? 0 : totalOf(id)));

  return { counts, elsewhere: counts.some((count) => count > 0) };
}

export function workspaceSwitcherLine(
  shared: string | undefined,
  waiting: number,
): string | undefined {
  const parts = [shared, waiting > 0 ? waitingWords(waiting) : undefined].filter(
    (part) => part !== undefined,
  );

  return parts.length === 0 ? undefined : parts.join(LINE_JOIN);
}

export function workspaceTileWords(
  name: string,
  shared: string | undefined,
  waiting: number,
): string {
  return [name, shared, waiting > 0 ? waitingWords(waiting) : undefined]
    .filter((part) => part !== undefined)
    .join(", ");
}
