import { describe, expect, it } from "vitest";
import { accountMemory, addressMemory, forgetAccountMemories } from "./address-memory.js";

describe("addressMemory", () => {
  it("reads back what it kept for an address", () => {
    const memory = addressMemory<number>(2);

    memory.keep("a", 1);
    memory.keep("a", 2);

    expect(memory.read("a")).toBe(2);
    expect(memory.read("b")).toBeUndefined();
  });

  it("forgets the address kept longest ago once past its limit", () => {
    const memory = addressMemory<number>(2);

    memory.keep("a", 1);
    memory.keep("b", 2);
    memory.keep("a", 3);
    memory.keep("c", 4);

    expect(memory.read("b")).toBeUndefined();
    expect(memory.read("a")).toBe(3);
    expect(memory.read("c")).toBe(4);
  });

  it("never reads one account's addresses for another account", () => {
    const memory = accountMemory<number>(2);

    memory("one").keep("a", 1);

    expect(memory("two").read("a")).toBeUndefined();
    expect(memory(undefined).read("a")).toBeUndefined();
    expect(memory("one").read("a")).toBeUndefined();
  });

  it("forgets every account's addresses on sign-out, even for the same account after", () => {
    const memory = accountMemory<number>(2);

    memory("one").keep("a", 1);
    forgetAccountMemories();

    expect(memory("one").read("a")).toBeUndefined();
  });
});
