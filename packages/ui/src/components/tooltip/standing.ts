export interface Standing {
  readonly anchor: HTMLElement;
  readonly region: HTMLElement | undefined;
  readonly hide: () => void;
  readonly holds: (node: Node) => boolean;
}

const standing: Standing[] = [];

export function topStanding(): Standing | undefined {
  return standing.at(-1);
}

export function heldByStanding(node: Node): boolean {
  return standing.some((each) => each.holds(node));
}

export function hintedControlOf(node: Node): HTMLElement | undefined {
  return standing.findLast((each) => each.holds(node))?.anchor;
}

export function takeDownOver(own: Standing): void {
  const at = standing.indexOf(own);

  if (at === -1) return;

  for (const each of standing.splice(at + 1).reverse()) each.hide();
}

export function unstand(own: Standing): void {
  const at = standing.indexOf(own);

  if (at !== -1) standing.splice(at, 1);
}

export function stand(own: Standing): void {
  const beneath = standing.findLastIndex((each) => each.holds(own.anchor));

  for (const each of standing.splice(beneath + 1).reverse()) each.hide();
  standing.push(own);
}
