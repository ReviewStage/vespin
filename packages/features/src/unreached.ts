export interface Unreached<Failure extends string> {
  readonly failure: Failure;
  readonly cause: unknown;
}

export function unreachedAs<const Failure extends string>(failure: Failure) {
  return (cause: unknown): Unreached<Failure> => ({ failure, cause });
}
