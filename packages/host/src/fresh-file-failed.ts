import { Data } from "effect";

export class FreshFileFailed extends Data.TaggedError("FreshFileFailed")<{
  readonly cause: unknown;
}> {}
