export function browserAfter(name: string): string {
  return name.endsWith("s") ? "' browser" : "'s browser";
}

export function browserOf(name: string): string {
  return `${name}${browserAfter(name)}`;
}
