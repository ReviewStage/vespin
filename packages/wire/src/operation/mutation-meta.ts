import { defineMeta, type Meta } from "@orpc/contract";

const [mutationMeta, getMutation] = defineMeta(
  "mutation",
  (incoming: true, _current: true | undefined) => incoming,
);

export { mutationMeta };

export function isMutation(procedure: { readonly "~orpc": { readonly meta: Meta } }): boolean {
  return getMutation(procedure) === true;
}
