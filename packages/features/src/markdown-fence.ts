const FENCE_LEAST = 3;

const BACKTICKS = /`+/gu;

const FENCE_LINE = /^ {0,3}(`{3,}|~{3,})([^\r\n]*)\r?$/u;

const CLOSER_TAIL = /^[ \t]*$/u;

const FENCE_OPENING = /^( {0,3})(`{3,}|~{3,})([^\r\n]*)\r?$/u;

const LIST_ITEM = /^ {0,3}(?:[-+*]|\d{1,9}[.)])(?:[ \t]|$)/u;

const INFO_WORD = /\S+/u;

export interface TextFence {
  readonly from: number;
  readonly to: number;
  readonly code: string;
  readonly lang: string | undefined;
}

const INDENTED_CODE = /^(?: {4}|\t)/u;

const BLANK = /^[ \t]*\r?$/u;

interface IndentedRun {
  readonly from: number;
  to: number;
  readonly lines: string[];
  readonly held: string[];
}

interface FenceScan {
  readonly found: TextFence[];
  open: OpenFence | undefined;
  indented: IndentedRun | undefined;
  inList: boolean;
  mayIndent: boolean;
}

interface OpenFence {
  readonly from: number;
  readonly run: string;
  readonly indent: number;
  readonly lang: string | undefined;
  readonly lines: string[];
}

export function fenceOpened(line: string): string | undefined {
  const [, run, info = ""] = FENCE_LINE.exec(line) ?? [];

  if (run === undefined) return undefined;

  return run.startsWith("`") && info.includes("`") ? undefined : run;
}

export function fenceCloses(line: string, run: string): boolean {
  const [, closer, tail = ""] = FENCE_LINE.exec(line) ?? [];

  return (
    closer !== undefined &&
    closer[0] === run[0] &&
    closer.length >= run.length &&
    CLOSER_TAIL.test(tail)
  );
}

export function fenceAfter(open: string | undefined, line: string): string | undefined {
  if (open === undefined) return fenceOpened(line);

  return fenceCloses(line, open) ? undefined : open;
}

export function openFenceAt(text: string, offset: number): string | undefined {
  let open: string | undefined;
  let at = 0;

  for (const line of text.split("\n")) {
    if (at + line.length >= offset) break;
    open = fenceAfter(open, line);
    at += line.length + 1;
  }

  return open;
}

export function lineInFence(text: string, at: number): boolean {
  let open: string | undefined;
  let start = 0;

  for (const line of text.split("\n")) {
    const end = start + line.length;

    if (at >= start && at <= end) return open !== undefined || fenceOpened(line) !== undefined;
    open = fenceAfter(open, line);
    start = end + 1;
  }

  return false;
}

function withoutIndent(line: string, indent: number): string {
  let cut = 0;

  while (cut < indent && line[cut] === " ") cut += 1;

  return line.slice(cut);
}

function closedFence(open: OpenFence, to: number): TextFence {
  return {
    from: open.from,
    to,
    code: open.lines.map((line) => withoutIndent(line, open.indent)).join("\n"),
    lang: open.lang,
  };
}

function openingOf(line: string, at: number, inList: boolean): OpenFence | undefined {
  const [, indent = "", run, info = ""] = FENCE_OPENING.exec(line) ?? [];

  if (run === undefined || fenceOpened(line) === undefined) return undefined;

  if (indent !== "" && inList) return undefined;

  return { from: at, run, indent: indent.length, lang: INFO_WORD.exec(info)?.[0], lines: [] };
}

function stillInList(inList: boolean, line: string): boolean {
  if (LIST_ITEM.test(line)) return true;

  return inList && (BLANK.test(line) || /^[ \t]/u.test(line));
}

function closedIndent(run: IndentedRun): TextFence {
  const code = run.lines.map((line) => line.replace(INDENTED_CODE, "").replace(/^ {1,3}$/u, ""));

  return { from: run.from, to: run.to, code: code.join("\n"), lang: undefined };
}

function scanLine(scan: FenceScan, line: string, at: number): void {
  const end = at + line.length;
  const blank = BLANK.test(line);
  const indented = scan.indented;

  if (scan.open !== undefined) {
    if (fenceCloses(line, scan.open.run)) {
      scan.found.push(closedFence(scan.open, end));
      scan.open = undefined;
      scan.mayIndent = true;
    } else scan.open.lines.push(line);

    return;
  }

  if (indented !== undefined && (blank || INDENTED_CODE.test(line))) {
    if (blank) indented.held.push(line);
    else {
      indented.lines.push(...indented.held.splice(0), line);
      indented.to = end;
    }

    return;
  }

  if (indented !== undefined) scan.found.push(closedIndent(indented));
  scan.indented = undefined;

  if (!blank && scan.mayIndent && !scan.inList && INDENTED_CODE.test(line)) {
    scan.indented = { from: at, to: end, lines: [line], held: [] };

    return;
  }

  scan.open = openingOf(line, at, scan.inList);
  scan.inList = scan.open === undefined && stillInList(scan.inList, line);
  scan.mayIndent = blank;
}

export function textFences(text: string): readonly TextFence[] {
  const scan: FenceScan = {
    found: [],
    open: undefined,
    indented: undefined,
    inList: false,
    mayIndent: true,
  };

  let at = 0;

  for (const line of text.split("\n")) {
    scanLine(scan, line, at);
    at += line.length + 1;
  }

  if (scan.open !== undefined) scan.found.push(closedFence(scan.open, text.length));

  if (scan.indented !== undefined) scan.found.push(closedIndent(scan.indented));

  return scan.found;
}

export function fencedBlock(words: string, info: string): string {
  const longest = Math.max(0, ...[...words.matchAll(BACKTICKS)].map(([run]) => run.length));
  const fence = "`".repeat(Math.max(FENCE_LEAST, longest + 1));

  return `${fence}${info}\n${words}\n${fence}`;
}
