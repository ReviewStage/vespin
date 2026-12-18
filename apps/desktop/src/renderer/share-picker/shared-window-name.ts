let picked: string | undefined;

export function keepSharedWindowName(name: string | undefined): void {
  picked = name;
}

export function sharedWindowName(): string | undefined {
  return picked;
}
