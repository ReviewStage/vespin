import { Context } from "effect";

export const DrawsGaps = Context.Reference<boolean>("@repo/host/DrawsGaps", {
  defaultValue: () => false,
});

export const ReadsThreadsApart = Context.Reference<boolean>("@repo/host/ReadsThreadsApart", {
  defaultValue: () => false,
});
