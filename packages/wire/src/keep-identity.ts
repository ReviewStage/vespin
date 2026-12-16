import { Array as Arr, Equal } from "effect";
import { isPlainRecord, type WireBoundaryInput } from "./json.js";

type Held = WireBoundaryInput;

type HeldRecord = { readonly [key: string]: Held };

function keptRecord(held: HeldRecord, next: HeldRecord): HeldRecord {
  const keys = Object.keys(next);
  const values: Held[] = [];
  let unchanged = keys.length === Object.keys(held).length;
  let reused = false;

  for (const key of keys) {
    const stood = Object.hasOwn(held, key);
    const value = stood ? kept(held[key], next[key]) : next[key];
    unchanged &&= stood && value === held[key];
    reused ||= value !== next[key];
    values.push(value);
  }

  if (unchanged) return held;

  if (!reused) return next;

  return Object.fromEntries(keys.map((key, at) => [key, values[at]]));
}

function keptList(held: readonly Held[], next: readonly Held[]): readonly Held[] {
  const values = [...next];
  const shortest = Math.min(held.length, next.length);
  let front = 0;

  while (front < shortest) {
    values[front] = kept(held[front], next[front]);

    if (values[front] !== held[front]) break;
    front += 1;
  }

  const reach = shortest - front - (held.length === next.length ? 1 : 0);
  let back = 0;

  while (back < reach) {
    const value = kept(held[held.length - 1 - back], next[next.length - 1 - back]);

    if (value !== held[held.length - 1 - back]) break;
    values[next.length - 1 - back] = value;
    back += 1;
  }

  for (let at = front + 1; at < next.length - back; at += 1) {
    values[at] = at < held.length - back ? kept(held[at], next[at]) : next[at];
  }

  const unchanged =
    values.length === held.length && values.every((value, at) => value === held[at]);

  if (unchanged) return held;

  return values.every((value, at) => value === next[at]) ? next : values;
}

function isHeldList(value: Held): value is readonly Held[] {
  return Arr.isArray(value);
}

function kept(held: Held, next: Held): Held {
  if (held === next) return held;

  if (isHeldList(next)) return isHeldList(held) ? keptList(held, next) : next;

  if (isPlainRecord(next)) return isPlainRecord(held) ? keptRecord(held, next) : next;

  return Equal.equals(held, next) ? held : next;
}

export function keepIdentity<Value>(held: Value, next: Value): Value {
  // SAFETY: both are one shape of the data this module is bounded to, which the walk reads as the JSON it is.
  const answer = kept(held as Held, next as Held);

  // SAFETY: what the walk answers is `held`, `next`, or a value equal to `next` built of their parts, so it is the caller's shape again.
  return answer as Value;
}
