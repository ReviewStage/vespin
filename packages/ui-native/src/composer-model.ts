export function pillStandsApart({
  pill,
  oneLine,
  focused,
  words,
}: {
  readonly pill: boolean;
  readonly oneLine: boolean;
  readonly focused: boolean;
  readonly words: string;
}): boolean {
  return pill && !oneLine && (focused || words !== "");
}
