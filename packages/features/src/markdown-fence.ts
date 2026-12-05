const FENCE_LEAST = 3;

const BACKTICKS = /`+/gu;

const FENCE_LINE = /^ {0,3}(`{3,}|~{3,})([^\r\n]*)\r?$/u;

const CLOSER_TAIL = /^[ \t]*$/u;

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

export function fencedBlock(words: string, info: string): string {
  const longest = Math.max(0, ...[...words.matchAll(BACKTICKS)].map(([run]) => run.length));
  const fence = "`".repeat(Math.max(FENCE_LEAST, longest + 1));

  return `${fence}${info}\n${words}\n${fence}`;
}
