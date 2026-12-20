import {
  isRecord,
  isWireArray,
  isWireString,
  type UnparsedWireValue,
  type WireRecord,
  type WireValue,
} from "@repo/wire";

type Swap = readonly [RegExp, string];

const TO_DEMO: readonly Swap[] = [
  [/Ada Lovelace/gu, "Daniel Brooks"],
  [/\bLovelace\b/gu, "Brooks"],
  [/\bAda\b/gu, "Daniel"],
  [/\bada@example\.com\b/gu, "daniel@example.com"],
  [/\bada\/(relay|ledger)\b/gu, "daniel/$1"],
  [/(github\.com|linear\.app|notion\.so)\/ada\b/gu, "$1/daniel"],
  [/"ada"/gu, '"daniel"'],
  [/^ada$/gu, "daniel"],
];

const FROM_DEMO: readonly Swap[] = [
  [/\bdaniel\/(relay|ledger)\b/gu, "ada/$1"],
  [/(github\.com|linear\.app|notion\.so)\/daniel\b/gu, "$1/ada"],
  [/^daniel$/gu, "ada"],
];

const TOUCHED_TO = /Ada|Lovelace|\bada\b/u;

const TOUCHED_FROM = /\bdaniel\b/u;

interface Persona {
  readonly swaps: readonly Swap[];
  readonly touched: RegExp;
  readonly held: WeakMap<WireRecord | readonly WireValue[], WireRecord | readonly WireValue[]>;
}

const TO: Persona = { swaps: TO_DEMO, touched: TOUCHED_TO, held: new WeakMap() };

const FROM: Persona = { swaps: FROM_DEMO, touched: TOUCHED_FROM, held: new WeakMap() };

function swapped(text: string, persona: Persona): string {
  if (!persona.touched.test(text)) return text;

  return persona.swaps.reduce((each, [pattern, word]) => each.replace(pattern, word), text);
}

function recast<Value>(value: Value, persona: Persona): Value {
  // SAFETY: what the fixture stages and what an act carries are wire values, and a recast keeps a value's shape.
  return wireRecast(value as UnparsedWireValue, persona) as Value;
}

function wireRecast(value: UnparsedWireValue, persona: Persona): UnparsedWireValue {
  if (isWireString(value)) return swapped(value, persona);

  if (!isWireArray(value) && !isRecord(value)) return value;

  const held = persona.held.get(value);

  if (held !== undefined) return held;

  const laid = isWireArray(value) ? arrayRecast(value, persona) : fieldsRecast(value, persona);

  persona.held.set(value, laid);
  persona.held.set(laid, laid);

  return laid;
}

function arrayRecast(value: readonly WireValue[], persona: Persona): readonly WireValue[] {
  const laid = value.map((each) => wireRecast(each, persona) ?? each);

  return laid.every((each, index) => each === value[index]) ? value : laid;
}

function fieldsRecast(value: WireRecord, persona: Persona): WireRecord {
  const entries = Object.entries(value);

  const laid = entries.map(
    ([key, each]) => [swapped(key, persona), wireRecast(each, persona) ?? each] as const,
  );

  const same = laid.every(
    ([key, each], index) => key === entries[index]?.[0] && each === entries[index]?.[1],
  );

  return same ? value : Object.fromEntries(laid);
}

export function demoPersona<Value>(value: Value): Value {
  return recast(value, TO);
}

export function demoPersonaBack<Value>(value: Value): Value {
  return recast(value, FROM);
}
