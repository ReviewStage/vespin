import { MessageChannel } from "node:worker_threads";
import { afterEach, expect, it, vi } from "vitest";
import { portTable, servePortTable } from "./port-table.js";

interface Answers {
  readonly rename: (asked: { readonly name: string }) => { readonly keys: string[] };
  readonly fails: () => void;
  readonly never: () => Promise<void>;
}

function table() {
  const { port1, port2 } = new MessageChannel();
  const asked: unknown[] = [];

  servePortTable<Answers>(port1, {
    rename: (named) => {
      asked.push(named);

      return { keys: Object.keys(named) };
    },
    fails: () => {
      throw new Error("the token is abc");
    },
    never: () => new Promise(() => undefined),
  });

  return { asked, answers: portTable<Answers>(port2), port1, port2 };
}

afterEach(() => vi.restoreAllMocks());

it("carries what is asked and what is answered", async () => {
  const { asked, answers, port1 } = table();
  expect(await answers.rename({ name: "a" })).toEqual({ keys: ["name"] });
  expect(asked).toEqual([{ name: "a" }]);
  port1.close();
});

it("refuses a failed call without its words", async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  const { answers, port1 } = table();
  const failed = await answers.fails().catch((error: Error) => error.message);
  expect(failed).toEqual(expect.any(String));
  expect(failed).not.toContain("abc");
  port1.close();
});

it("rejects what is still waiting when the far end goes", async () => {
  const { answers, port1 } = table();
  await answers.rename({ name: "a" });
  const waiting = expect(answers.never()).rejects.toThrow();
  port1.close();
  await waiting;
});
