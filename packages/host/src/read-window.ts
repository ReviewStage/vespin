export const WINDOW_READ = {
  READING: "reading",
  ROWS: "rows",
  FAILED: "failed",
} as const;

export type ReadWindow<Row> =
  | { readonly status: typeof WINDOW_READ.READING }
  | {
      readonly status: typeof WINDOW_READ.ROWS;
      readonly rows: readonly Row[];
      readonly settled: boolean;
    }
  | { readonly status: typeof WINDOW_READ.FAILED };

export interface QueryRead<Row> {
  readonly enabled: boolean;
  readonly ready: boolean;
  readonly failed: boolean;
  readonly rows: readonly Row[] | undefined;
}

const NO_ROWS: readonly never[] = [];

const READING: ReadWindow<never> = { status: WINDOW_READ.READING };

const FAILED: ReadWindow<never> = { status: WINDOW_READ.FAILED };

export function readWindow<Row>(
  read: QueryRead<Row>,
  last: readonly Row[] | undefined,
): ReadWindow<Row> {
  if (read.failed) return FAILED;

  if (!read.enabled) return READING;

  if (read.ready && read.rows !== undefined) {
    return { status: WINDOW_READ.ROWS, rows: read.rows, settled: true };
  }

  return last === undefined ? READING : { status: WINDOW_READ.ROWS, rows: last, settled: false };
}

export function windowRows<Row>(window: ReadWindow<Row>): readonly Row[] {
  return window.status === WINDOW_READ.ROWS ? window.rows : NO_ROWS;
}
