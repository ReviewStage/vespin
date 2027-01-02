import { Array as Arr, Equal } from "effect";
import type { ReadonlyRecord } from "effect/Record";
import { isPlainRecord, type WireBoundaryInput } from "./json.js";

type Held = WireBoundaryInput;

type HeldRecord = ReadonlyRecord<string, Held>;

function fieldsReused(held: HeldRecord, next: HeldRecord, until?: string): [string, Held][] {
  const reused: [string, Held][] = [];

  for (const key in next) {
    if (key === until) break;

    if (Object.hasOwn(next, key) && held[key] !== next[key]) reused.push([key, held[key]]);
  }

  return reused;
}

function keptRecord(held: HeldRecord, next: HeldRecord): HeldRecord {
  let fields: [string, Held][] | undefined;
  let unmatched = 0;
  let unchanged = true;
  let reused = false;

  for (const key in held) if (Object.hasOwn(held, key)) unmatched += 1;

  for (const key in next) {
    if (!Object.hasOwn(next, key)) continue;
    const stood = Object.hasOwn(held, key);
    const value = stood ? kept(held[key], next[key]) : next[key];

    if (stood) unmatched -= 1;

    if (unchanged && !(stood && value === held[key])) {
      unchanged = false;

      if (reused) fields = fieldsReused(held, next, key);
    }

    if (value === next[key]) continue;
    reused = true;

    if (unchanged) continue;
    fields ??= [];
    fields.push([key, value]);
  }

  if (unchanged && unmatched === 0) return held;

  if (!reused) return next;

  return { ...next, ...Object.fromEntries(fields ?? fieldsReused(held, next)) };
}

function keptList(held: readonly Held[], next: readonly Held[]): readonly Held[] {
  const shortest = Math.min(held.length, next.length);
  let front = 0;
  let parted: Held;

  while (front < shortest) {
    parted = kept(held[front], next[front]);

    if (parted !== held[front]) break;
    front += 1;
  }

  if (front === held.length && front === next.length) return held;

  const values = [...next];

  for (let at = 0; at < front; at += 1) values[at] = held[at];

  if (front < shortest) values[front] = parted;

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
