const IDENTITY_HUE_COUNT = 6;

let characters: Intl.Segmenter | undefined;

export function identityHue(id: string): number {
  let hash = 0;

  for (const character of id) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;

  return (hash % IDENTITY_HUE_COUNT) + 1;
}

export function identityLetter(name: string): string {
  characters ??= new Intl.Segmenter(undefined, { granularity: "grapheme" });
  const [first] = characters.segment(name.trim());

  return first === undefined ? "" : first.segment.toUpperCase();
}
