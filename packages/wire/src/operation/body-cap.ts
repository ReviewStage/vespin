import { defineMeta } from "@orpc/contract";

export const [bodyCap, getBodyCap] = defineMeta(
  "bodyCap",
  (incoming: number, _current: number | undefined) => incoming,
);
