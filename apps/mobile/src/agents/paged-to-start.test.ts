import { act, createElement } from "react";
import { create } from "react-test-renderer";
import { afterEach, expect, it, vi } from "vitest";
import { type PagedToStart, usePagedToStart } from "./paged-to-start.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

const HELD = { messages: ["newest", "oldest"], before: 7 };

type ReadOlder = () => Promise<{ readonly more: boolean }>;

async function mounted(readOlder: ReadOlder) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const draws: PagedToStart<typeof HELD>[] = [];

  function Chat({ subject, held }: { readonly subject: string; readonly held: typeof HELD }) {
    draws.push(usePagedToStart(subject, held, readOlder));

    return null;
  }

  const drawn = (subject: string, held = HELD) => createElement(Chat, { subject, held });
  const chat = await act(async () => create(drawn("manager-a")));

  return {
    now: () => draws.at(-1),
    show: (subject: string, held?: typeof HELD) =>
      act(async () => chat.update(drawn(subject, held))),
    ask: () => act(async () => draws.at(-1)?.ask(HELD.before)),
  };
}

it("a chat offers older messages until an older read finds none, and another chat still offers its own", async () => {
  const answers = [{ more: true }, { more: false }];
  const chat = await mounted(async () => answers.shift() ?? { more: false });

  await chat.ask();
  expect(chat.now()?.read).toBe(HELD);

  await chat.ask();
  expect(chat.now()?.read).toEqual({ messages: HELD.messages });

  await chat.show("manager-b");
  expect(chat.now()?.read).toBe(HELD);
});

it("a chat paged to its start offers older messages again once the device lets its oldest go", async () => {
  const chat = await mounted(async () => ({ more: false }));
  await chat.ask();

  const landed = { messages: [...HELD.messages, "first"], before: 3 };
  await chat.show("manager-a", landed);
  expect(chat.now()?.read).toEqual({ messages: landed.messages });

  await chat.show("manager-a", HELD);
  expect(chat.now()?.read).toBe(HELD);
});
