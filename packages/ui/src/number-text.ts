const COUNT = new Intl.NumberFormat("en-US");

const COMPACT = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});

export function countText(value: number): string {
  return COUNT.format(value);
}

export function compactText(value: number): string {
  return COMPACT.format(value);
}
