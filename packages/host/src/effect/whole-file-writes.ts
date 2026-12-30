import { Context } from "effect";

export const WholeFileWrites = Context.Reference<boolean>("@repo/host/WholeFileWrites", {
  defaultValue: () => false,
});
