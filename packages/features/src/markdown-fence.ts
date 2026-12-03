/**
 * markdown-fence.ts -- one rule for a Markdown line's code fence, as CommonMark reads it, and a fence written around words.
 *
 * A fence opens on a line of up to three spaces, then a run of three or more
 * backticks or tildes, and an info string with no backtick after a run of
 * backticks. It closes on a run of its own character at least as long, with
 * only spaces or tabs after it. A line may end in CRLF: its `\r` is no word
 * of the line's. A fence left open runs to the end of the words.
 */

const FENCE_LEAST = 3;

const BACKTICKS = /`+/gu;

/** A fence line: its indent, its run, and what follows the run, a CRLF's `\r` left out. */
const FENCE_LINE = /^ {0,3}(`{3,}|~{3,})([^\r\n]*)\r?$/u;

/** What may follow a closing run. */
const CLOSER_TAIL = /^[ \t]*$/u;

/** The run a line opens a fence with, or none where it opens no fence. */
export function fenceOpened(line: string): string | undefined {
  const [, run, info = ""] = FENCE_LINE.exec(line) ?? [];

  if (run === undefined) return undefined;

  return run.startsWith("`") && info.includes("`") ? undefined : run;
}

/** Whether a line closes the fence opened with `run`. */
export function fenceCloses(line: string, run: string): boolean {
  const [, closer, tail = ""] = FENCE_LINE.exec(line) ?? [];

  return (
    closer !== undefined &&
    closer[0] === run[0] &&
    closer.length >= run.length &&
    CLOSER_TAIL.test(tail)
  );
}

/** The fence left open after a line, read with `open` the one open before it, none for none. */
export function fenceAfter(open: string | undefined, line: string): string | undefined {
  if (open === undefined) return fenceOpened(line);

  return fenceCloses(line, open) ? undefined : open;
}

/** The fence still open before the line holding `offset`, read from the words' start. */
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

/** Whether the line holding `at` stands inside a fenced block, its own fence lines included. */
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

/** The words fenced as a block with `info` after its opener, its run longer than any backtick run inside. */
export function fencedBlock(words: string, info: string): string {
  const longest = Math.max(0, ...[...words.matchAll(BACKTICKS)].map(([run]) => run.length));
  const fence = "`".repeat(Math.max(FENCE_LEAST, longest + 1));

  return `${fence}${info}\n${words}\n${fence}`;
}
