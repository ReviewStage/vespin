const COUNT = new Intl.NumberFormat("en-US");

export function countText(value: number): string {
  return COUNT.format(value);
}
