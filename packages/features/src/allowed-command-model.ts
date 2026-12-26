const ANY_REST = "*";

export function allowedCommandWords(prefix: readonly string[]): string {
  return [...prefix, ANY_REST].join(" ");
}
