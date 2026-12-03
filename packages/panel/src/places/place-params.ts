export type PlaceParams = Readonly<Record<string, string | undefined>>;

interface MatchParams {
  readonly params: PlaceParams;
}

export function placeParamsOf(matches: readonly MatchParams[]): PlaceParams {
  return Object.assign({}, ...matches.map((match) => match.params));
}
