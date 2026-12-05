import { expect, test } from "vitest";
import { itemInboxes } from "./item-inboxes.js";

function hosted() {
  let claimed: ReadonlyMap<string, string> = new Map();

  const inboxes = itemInboxes<string, string>((change) => {
    claimed = change(claimed);
  });

  return { inboxes, hosts: () => [...claimed.keys()] };
}

test("a card that lets its reply box go while shown releases its host and its inbox", () => {
  const { inboxes, hosts } = hosted();
  const release = inboxes.claim("item", "held");
  inboxes.set("item", "inbox");

  release();
  inboxes.letGo("item", "inbox");

  expect(hosts()).toEqual([]);
  expect(inboxes.get("item")).toBeUndefined();
});

test("a hidden feed keeps its hosts and inboxes, and its cards take them back on show", () => {
  const { inboxes, hosts } = hosted();
  const release = inboxes.claim("item", "held");
  inboxes.set("item", "inbox");

  inboxes.hide();
  release();
  inboxes.letGo("item", "inbox");
  expect(hosts()).toEqual(["item"]);
  expect(inboxes.get("item")).toBe("inbox");

  inboxes.claim("item", "held");
  inboxes.set("item", "inbox");
  inboxes.show();

  expect(hosts()).toEqual(["item"]);
  expect(inboxes.get("item")).toBe("inbox");
});

test("on show, a host no card took back is released with its inbox", () => {
  const { inboxes, hosts } = hosted();
  const release = inboxes.claim("gone", "held");
  inboxes.set("gone", "inbox");

  inboxes.hide();
  release();
  inboxes.letGo("gone", "inbox");
  inboxes.show();

  expect(hosts()).toEqual([]);
  expect(inboxes.get("gone")).toBeUndefined();
});
