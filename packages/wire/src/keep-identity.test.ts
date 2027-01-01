import { assert, it } from "vitest";
import { keepIdentity } from "./keep-identity.js";

const row = (id: string, words = "said") => ({ id, parts: [{ words }] });

it("answers the held value for an equal one, copying no list on the way", () => {
  const held = { rows: [row("a"), row("b")], beside: { at: 1, none: null } };
  const next = structuredClone(held);
  let copies = 0;

  Object.defineProperty(next.rows, Symbol.iterator, {
    value: () => {
      copies += 1;

      return held.rows.values();
    },
  });

  assert.strictEqual(keepIdentity(held, next), held);
  assert.strictEqual(copies, 0);
});

it("keeps every unmoved row around one put in, taken out, or changed", () => {
  const [a, b, c] = [row("a"), row("b"), row("c")];
  const held = [a, b, c];

  for (const next of [
    [a, b, c, row("d")],
    [row("d"), a, b, c],
    [a, row("d"), b, c],
    [a, c],
    [b, c],
    [a, b],
    [a, row("b", "changed"), c],
    [],
  ]) {
    const kept = keepIdentity(held, structuredClone(next));
    assert.deepEqual(kept, next);

    for (const item of kept) {
      const same = held.find(({ id }) => id === item.id);

      if (same !== undefined && item.parts[0]?.words === "said") assert.strictEqual(item, same);
    }
  }
});

it("keeps a record's unmoved fields before and after one that moved, in the next one's order", () => {
  const held = { first: row("a"), middle: 1, last: row("b") };
  const next = { last: row("b"), middle: 2, first: row("a") };
  const kept = keepIdentity(held, next);

  assert.deepEqual(kept, next);
  assert.deepEqual(Object.keys(kept), ["last", "middle", "first"]);
  assert.strictEqual(kept.first, held.first);
  assert.strictEqual(kept.last, held.last);
});

it("drops a field the next record lacks and tells an absent field from an undefined one", () => {
  const held = { kept: row("a"), gone: undefined };
  const fewer = keepIdentity<{ kept: ReturnType<typeof row> }>(held, { kept: row("a") });
  assert.deepEqual(Object.keys(fewer), ["kept"]);
  assert.strictEqual(fewer.kept, held.kept);

  const swapped = { kept: held.kept, other: undefined };
  assert.strictEqual(keepIdentity<object>(held, swapped), swapped);
});
