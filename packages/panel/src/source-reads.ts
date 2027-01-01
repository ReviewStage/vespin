import type { FailureFacts } from "@repo/features/failure-facts";
import type { AppHostRead } from "@repo/host/app-state";
import type { LiveReadSource } from "@repo/host/read-transport";

class SourceReadFailed extends Error {
  constructor(cause: FailureFacts | undefined) {
    super("The host could not answer a read.", cause === undefined ? undefined : { cause });
    this.name = "SourceReadFailed";
  }
}

function landed<Rows>(
  source: LiveReadSource<Rows>,
  rowsOf: (read: AppHostRead<Rows>) => Rows | undefined,
): Promise<Rows> {
  const { promise, resolve, reject } = Promise.withResolvers<Rows>();

  const settle = (): void => {
    const read = source.snapshot();
    const rows = read === undefined ? undefined : rowsOf(read);

    if (rows !== undefined) resolve(rows);
    else if (read?.failed === true) reject(new SourceReadFailed(read.cause));
  };

  const release = source.subscribe(settle);
  settle();

  return promise.finally(release);
}

export async function readServed<Rows>(source: LiveReadSource<Rows>): Promise<Rows> {
  const release = source.subscribe(() => undefined);

  try {
    const held = source.snapshot();

    if (held?.failed === true && (held.rows === undefined || held.kept === true)) {
      await source.retry();
    }

    return await landed(source, (read) => (read.kept === true ? undefined : read.rows));
  } finally {
    release();
  }
}

export async function readDrawn<Rows>(source: LiveReadSource<Rows>): Promise<Rows> {
  const held = source.snapshot();

  return held?.rows === undefined && held?.failed === true
    ? readServed(source)
    : landed(source, (read) => read.rows);
}

export function followRows<Rows>(
  source: LiveReadSource<Rows>,
  onRows: (rows: Rows) => void,
): () => void {
  let told = source.snapshot()?.rows;

  return source.subscribe(() => {
    const rows = source.snapshot()?.rows;

    if (rows === undefined || rows === told) return;
    told = rows;
    onRows(rows);
  });
}
