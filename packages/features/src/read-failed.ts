export interface ReadQuery {
  readonly isError: boolean;
  readonly data?: object | undefined;
}

export function readFailed(query: ReadQuery): boolean {
  return query.isError || (query.data !== undefined && "failure" in query.data);
}
