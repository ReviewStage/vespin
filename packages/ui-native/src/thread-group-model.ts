import { CHAT_STAMP_MARK, type ChatStampMark } from "@repo/features/manager-chat-ask";

const RUN_REACH_MS = 5 * 60 * 1000;

type Grouped = {
  readonly writer: {
    readonly name: string;
    readonly agent: boolean;
    readonly id?: string | undefined;
  };
  readonly at: number;
  readonly pending?: boolean | undefined;
  readonly after?: readonly unknown[] | undefined;
  readonly stamp?: { readonly mark?: ChatStampMark } | undefined;
};

function sameWriter(last: Grouped["writer"], next: Grouped["writer"]): boolean {
  if (last.agent !== next.agent) return false;

  if (last.id !== undefined && next.id !== undefined) return last.id === next.id;

  return last.name === next.name;
}

function joins(last: Grouped, next: Grouped): boolean {
  if ((last.after?.length ?? 0) > 0) return false;

  if (next.stamp?.mark === CHAT_STAMP_MARK.WITHDREW) return false;

  if ((last.pending === true) !== (next.pending === true)) return false;

  return (
    sameWriter(last.writer, next.writer) && next.at >= last.at && next.at - last.at <= RUN_REACH_MS
  );
}

export function threadRuns<Message extends Grouped & { readonly id: string }>(
  messages: readonly Message[],
  alone?: string | undefined,
  leads?: string | undefined,
  asking?: string | undefined,
): readonly (readonly Message[])[] {
  const runs: Message[][] = [];

  for (const message of messages) {
    const run = runs.at(-1);
    const last = run?.at(-1);

    const joinsRun =
      run !== undefined &&
      last !== undefined &&
      last.id !== alone &&
      last.id !== asking &&
      message.id !== alone &&
      message.id !== leads &&
      message.id !== asking &&
      joins(last, message);

    if (joinsRun) run.push(message);
    else runs.push([message]);
  }

  return runs;
}

export function newestRuns<Message>(
  runs: readonly (readonly Message[])[],
  least: number,
): readonly (readonly Message[])[] {
  let held = 0;
  let from = runs.length;

  while (from > 0 && held < least) {
    from -= 1;
    held += runs[from]?.length ?? 0;
  }

  return from === 0 ? runs : runs.slice(from);
}
