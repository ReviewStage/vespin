import { Array as Arr, Predicate } from "effect";
import { useLayoutEffect, useState } from "react";

type Press = (...args: never[]) => void;

type Fields = { readonly [key: string]: Drawn };

type Drawn = string | number | boolean | null | undefined | Press | readonly Drawn[] | Fields;

interface Steady<Value> {
  latest: Value;
  readonly drawn: Value;
}

function isPress(value: Drawn): value is Press {
  return Predicate.isFunction(value);
}

function isList(value: Drawn): value is readonly Drawn[] {
  return Arr.isArray(value);
}

function isFields(value: Drawn): value is Fields {
  return Predicate.isObject(value) && !Arr.isArray(value);
}

function drawsSame(one: Drawn, other: Drawn): boolean {
  if (Object.is(one, other) || (isPress(one) && isPress(other))) return true;

  if (isList(one) && isList(other))
    return one.length === other.length && one.every((item, at) => drawsSame(item, other[at]));

  if (!isFields(one) || !isFields(other)) return false;
  const keys = Object.keys(one);

  return (
    keys.length === Object.keys(other).length &&
    keys.every((key) => key in other && drawsSame(one[key], other[key]))
  );
}

function pressingLatest(value: Drawn, latest: () => Drawn): Drawn {
  if (isPress(value)) {
    return (...args: never[]) => {
      const press = latest();

      if (isPress(press)) press(...args);
    };
  }

  if (isList(value)) {
    return value.map((item, at) =>
      pressingLatest(item, () => {
        const list = latest();

        return isList(list) ? list[at] : undefined;
      }),
    );
  }

  if (!isFields(value)) return value;

  return Object.fromEntries(
    Object.entries(value).map(([key, field]) => [
      key,
      pressingLatest(field, () => {
        const fields = latest();

        return isFields(fields) ? fields[key] : undefined;
      }),
    ]),
  );
}

function drawnOf<Value>(value: Value): Drawn {
  // SAFETY: a bar's menu, face, and presses are plain data and functions alone.
  return value as Drawn;
}

function steadyOf<Value>(value: Value): Steady<Value> {
  const steady: Steady<Value> = {
    latest: value,
    // SAFETY: the copy holds the value's own fields, each press replaced by one that presses the newest.
    drawn: pressingLatest(drawnOf(value), () => drawnOf(steady.latest)) as Value,
  };

  return steady;
}

export function useSteady<Value>(value: Value): Value {
  const [held, hold] = useState(() => steadyOf(value));
  const same = drawsSame(drawnOf(held.latest), drawnOf(value));
  const steady = same ? held : steadyOf(value);

  if (!same) hold(steady);

  useLayoutEffect(() => {
    steady.latest = value;
  });

  return steady.drawn;
}
