function ownerMark(name: string): string {
  return name.endsWith("s") ? "'" : "'s";
}

export function browserAfter(name: string): string {
  return `${ownerMark(name)} browser`;
}

export function browserOf(name: string): string {
  return `${name}${browserAfter(name)}`;
}

export function desktopOf(name: string): string {
  return `${name}${ownerMark(name)} desktop`;
}
