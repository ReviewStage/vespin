import { Duration } from "effect";

const RETURN_AFTER = Duration.seconds(3);

export function returnWatch(away: boolean, now: () => number): (away: boolean) => boolean {
  let awayAt = away ? now() : undefined;

  return (isAway) => {
    if (isAway) {
      awayAt ??= now();

      return false;
    }

    const left = awayAt;
    awayAt = undefined;

    return left !== undefined && now() - left > Duration.toMillis(RETURN_AFTER);
  };
}
