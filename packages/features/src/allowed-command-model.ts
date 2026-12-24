const ANY_REST = "*";

export function allowedCommandWords(prefix: readonly string[]): string {
  return [...prefix, ANY_REST].join(" ");
}

export function samePrefix(one: readonly string[], other: readonly string[]): boolean {
  return one.length === other.length && one.every((word, at) => word === other[at]);
}
