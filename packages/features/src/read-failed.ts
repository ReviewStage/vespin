export interface ReadQuery {
  readonly isError: boolean;
  readonly data?: unknown;
}

export function readFailed(query: ReadQuery): boolean {
  return (
    query.isError ||
    (typeof query.data === "object" && query.data !== null && "failure" in query.data)
  );
}
