export const DRAFT_KIND = {
  SLACK: "slack",
  EMAIL: "email",
  DRAFT: "draft",
} as const;

export type DraftKind = (typeof DRAFT_KIND)[keyof typeof DRAFT_KIND];

export const DRAFT_WORDS = {
  TITLE: {
    [DRAFT_KIND.SLACK]: "Slack message",
    [DRAFT_KIND.EMAIL]: "Email",
    [DRAFT_KIND.DRAFT]: "Draft",
  } as const satisfies Record<DraftKind, string>,
  SUBJECT: "Subject",
  COPY_WHAT: {
    BODY: "message",
    SUBJECT: "subject",
  },
} as const;

export const DRAFT_MARK = {
  BOLD: "bold",
  ITALIC: "italic",
  STRIKE: "strike",
  CODE: "code",
} as const;

export type DraftMark = (typeof DRAFT_MARK)[keyof typeof DRAFT_MARK];

export const DRAFT_RUN = {
  TEXT: "text",
  MARK: "mark",
  LINK: "link",
} as const;

export type DraftRun =
  | { readonly kind: typeof DRAFT_RUN.TEXT; readonly text: string }
  | {
      readonly kind: typeof DRAFT_RUN.MARK;
      readonly mark: DraftMark;
      readonly runs: readonly DraftRun[];
    }
  | {
      readonly kind: typeof DRAFT_RUN.LINK;
      readonly url: string;
      readonly runs: readonly DraftRun[];
    };

export interface Draft {
  readonly kind: DraftKind;
  readonly subject: string | undefined;
  readonly runs: readonly DraftRun[];
}

export interface DraftCopy {
  readonly html: string;
  readonly text: string;
}

const MARK_OF = {
  "*": DRAFT_MARK.BOLD,
  _: DRAFT_MARK.ITALIC,
  "~": DRAFT_MARK.STRIKE,
  "`": DRAFT_MARK.CODE,
} as const satisfies Record<string, DraftMark>;

const MARK_OF_CHARACTER: ReadonlyMap<string, DraftMark> = new Map(Object.entries(MARK_OF));

const MARK_ELEMENT = {
  [DRAFT_MARK.BOLD]: "b",
  [DRAFT_MARK.ITALIC]: "i",
  [DRAFT_MARK.STRIKE]: "s",
  [DRAFT_MARK.CODE]: "code",
} as const satisfies Record<DraftMark, string>;

const SUBJECT_LEAD = "subject:";

const SLACK_LINK = /^<((?:https?:\/\/|mailto:)[^|>\s]+)(?:\|([^>\n]*))?>/u;

const BOUNDARY = /[^\p{L}\p{N}]/u;

function edgeAt(text: string, at: number): boolean {
  const character = text[at];

  return character === undefined || BOUNDARY.test(character);
}

function closingOf(text: string, from: number, marker: string): number | undefined {
  const lineEnd = text.indexOf("\n", from);
  const end = lineEnd === -1 ? text.length : lineEnd;

  for (
    let at = text.indexOf(marker, from + 2);
    at !== -1 && at < end;
    at = text.indexOf(marker, at + 1)
  ) {
    const inner = text[at - 1];

    if (inner !== undefined && !/\s/u.test(inner) && edgeAt(text, at + 1)) return at;
  }

  return undefined;
}

function pushText(runs: DraftRun[], text: string): void {
  const last = runs.at(-1);

  if (last?.kind === DRAFT_RUN.TEXT)
    runs[runs.length - 1] = { kind: DRAFT_RUN.TEXT, text: last.text + text };
  else if (text !== "") runs.push({ kind: DRAFT_RUN.TEXT, text });
}

function slackRuns(text: string): DraftRun[] {
  const runs: DraftRun[] = [];
  let at = 0;

  while (at < text.length) {
    const character = text[at] ?? "";
    const link = character === "<" ? SLACK_LINK.exec(text.slice(at)) : null;

    if (link !== null) {
      const [whole, url = "", label] = link;

      const words: DraftRun[] =
        label === undefined || label === ""
          ? [{ kind: DRAFT_RUN.TEXT, text: url }]
          : slackRuns(label);

      runs.push({ kind: DRAFT_RUN.LINK, url, runs: words });
      at += whole.length;
      continue;
    }

    const mark = MARK_OF_CHARACTER.get(character);

    const opens =
      mark !== undefined && (at === 0 || edgeAt(text, at - 1)) && !/\s/u.test(text[at + 1] ?? " ");

    const closes = opens ? closingOf(text, at, character) : undefined;

    if (mark === undefined || closes === undefined) {
      pushText(runs, character);
      at += 1;
      continue;
    }

    const inner = text.slice(at + 1, closes);
    runs.push({
      kind: DRAFT_RUN.MARK,
      mark,
      runs: mark === DRAFT_MARK.CODE ? [{ kind: DRAFT_RUN.TEXT, text: inner }] : slackRuns(inner),
    });
    at = closes + 1;
  }

  return runs;
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

const COLLAPSED_SPACE = /(?<=[ \n]) /gu;

function runsHtml(runs: readonly DraftRun[]): string {
  return runs
    .map((run) => {
      if (run.kind === DRAFT_RUN.TEXT)
        return escapeHtml(run.text).replace(COLLAPSED_SPACE, "&nbsp;").replaceAll("\n", "<br>");

      if (run.kind === DRAFT_RUN.LINK)
        return `<a href="${escapeHtml(run.url)}">${runsHtml(run.runs)}</a>`;
      const element = MARK_ELEMENT[run.mark];

      return `<${element}>${runsHtml(run.runs)}</${element}>`;
    })
    .join("");
}

function runsText(runs: readonly DraftRun[]): string {
  return runs
    .map((run) => {
      if (run.kind === DRAFT_RUN.TEXT) return run.text;
      const words = runsText(run.runs);

      if (run.kind === DRAFT_RUN.MARK || words === run.url) return words;

      return `${words} (${run.url})`;
    })
    .join("");
}

export function draftKindOf(language: string): DraftKind | undefined {
  return Object.values(DRAFT_KIND).find((kind) => kind === language);
}

export function readDraft(kind: DraftKind, text: string): Draft {
  if (kind === DRAFT_KIND.SLACK) return { kind, subject: undefined, runs: slackRuns(text) };
  const [first = "", ...rest] = text.split("\n");

  const subject =
    kind === DRAFT_KIND.EMAIL && first.toLowerCase().startsWith(SUBJECT_LEAD)
      ? first.slice(SUBJECT_LEAD.length).trim()
      : undefined;

  const blank = rest.findIndex((line) => line.trim() !== "");

  const body =
    subject === undefined ? text : rest.slice(blank === -1 ? rest.length : blank).join("\n");

  return { kind, subject, runs: body === "" ? [] : [{ kind: DRAFT_RUN.TEXT, text: body }] };
}

export function draftCopy(draft: Draft): DraftCopy {
  return { html: runsHtml(draft.runs), text: runsText(draft.runs) };
}
