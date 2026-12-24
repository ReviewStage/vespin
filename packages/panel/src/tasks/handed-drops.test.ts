// @vitest-environment jsdom

import { DROP_PAYLOAD } from "@repo/ui";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import {
  type HandedDrop,
  handDrop,
  handedOf,
  useDropsHanded,
  useHandedDrops,
  useHandedDropsOwner,
} from "./handed-drops.js";

afterEach(() => {
  vi.useRealTimers();
});

test("a drop from Finder hands its files and no words", () => {
  const picture = new File(["png"], "shot.png", { type: "image/png" });

  expect(handedOf({ kind: DROP_PAYLOAD.FILES, files: [picture] })).toEqual({
    files: [picture],
    words: undefined,
  });
});

test("a dragged link is handed as its address, not its title", () => {
  expect(
    handedOf({ kind: DROP_PAYLOAD.LINK, link: "https://example.com/a", text: "Example page" }),
  ).toEqual({ files: [], words: "https://example.com/a" });
});

test("dragged text is handed trimmed, and blank text hands no words", () => {
  expect(handedOf({ kind: DROP_PAYLOAD.TEXT, text: "  look at this  " })).toEqual({
    files: [],
    words: "look at this",
  });
  expect(handedOf({ kind: DROP_PAYLOAD.TEXT, text: "   " })).toEqual({
    files: [],
    words: undefined,
  });
});

function Composer({ to, took }: { to: string; took: HandedDrop[] }) {
  useHandedDrops(
    to,
    (drop) => {
      took.push(drop);

      return true;
    },
    true,
  );

  return null;
}

function Page({ to, took, heard }: { to: string; took: HandedDrop[]; heard: string[] }) {
  useDropsHanded(to, () => heard.push(to));

  return createElement(Composer, { to, took });
}

function mounted(to: string) {
  const took: HandedDrop[] = [];
  const heard: string[] = [];
  const host = document.createElement("div");
  const root = createRoot(host);
  act(() => root.render(createElement(Page, { to, took, heard })));

  return { took, heard, unmount: () => act(() => root.unmount()) };
}

test("a Manager's page hears a drop even when its open chat box takes it first", () => {
  const page = mounted("manager-open");

  act(() => void handDrop("manager-open", { files: [], words: "look at this" }));

  expect(page.took).toEqual([{ files: [], words: "look at this" }]);
  expect(page.heard).toEqual(["manager-open"]);
  page.unmount();
});

test("a drop handed before the page opens is heard once it opens", () => {
  handDrop("manager-closed", { files: [], words: "for later" });
  const page = mounted("manager-closed");

  expect(page.took).toEqual([{ files: [], words: "for later" }]);
  expect(page.heard).toEqual(["manager-closed"]);
  page.unmount();
});

test("a composer ready a minute after the drop still receives its files", () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const picture = new File(["png"], "shot.png", { type: "image/png" });
  handDrop("agent-slow", { files: [picture], words: undefined });
  vi.setSystemTime(Date.now() + 60_000);

  const page = mounted("agent-slow");

  expect(page.took).toEqual([{ files: [picture], words: undefined }]);
  page.unmount();
});

function AccountWindow({ account, took }: { account: string; took: HandedDrop[] | undefined }) {
  useHandedDropsOwner(account);

  return took === undefined ? null : createElement(Composer, { to: "agent-shared", took });
}

test("a drop one account made never reaches the next account's composer", () => {
  const took: HandedDrop[] = [];
  const root = createRoot(document.createElement("div"));
  act(() => root.render(createElement(AccountWindow, { account: "ada", took: undefined })));
  handDrop("agent-shared", { files: [], words: "for ada" });

  act(() => root.render(createElement(AccountWindow, { account: "grace", took })));

  expect(took).toEqual([]);
  act(() => root.unmount());
});

test("a blank drop hands nothing and opens nothing", () => {
  const page = mounted("manager-blank");
  let handed = true;

  act(() => {
    handed = handDrop("manager-blank", handedOf({ kind: DROP_PAYLOAD.TEXT, text: "   " }));
  });

  expect(handed).toBe(false);
  expect(page.took).toEqual([]);
  expect(page.heard).toEqual([]);
  page.unmount();
});
