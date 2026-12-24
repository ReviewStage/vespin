import { expect, test } from "vitest";
import { type FolderEntry, type FolderListing, TREE_STANDING } from "./contract.js";
import { browseFolders } from "./folder-browser.js";
import { treeNodes } from "./folder-tree.js";

const file = (name: string): FolderEntry => ({ name, folder: false });
const folder = (name: string): FolderEntry => ({ name, folder: true });
const listing = (...entries: FolderEntry[]): FolderListing => ({ entries, truncated: false });

const FOLDERS = new Map<string, FolderListing>([
  ["", listing(folder("src"), folder("docs"), file("README.md"))],
  ["src", listing(file("seats.ts"))],
  ["docs", listing(file("guide.md"))],
  ["lone", listing(folder("panel"))],
  ["lone/panel", listing(file("seats.ts"))],
]);

const REFUSED: FolderListing = { notice: "Couldn't load the files.", retry: true };

const read = (path: string) => Promise.resolve(FOLDERS.get(path) ?? REFUSED);

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

const rows = (browser: ReturnType<typeof browseFolders>) =>
  treeNodes(browser.now().listings, { file: () => ({}), folder: {} });

const names = (browser: ReturnType<typeof browseFolders>) => rows(browser).map((row) => row.label);

test("a root listed again with a file added and a folder gone keeps an open folder open", async () => {
  const browser = browseFolders(read);
  await browser.reveal("src/seats.ts");
  browser.listed("", listing(folder("src"), file("README.md"), file("CHANGELOG.md")));

  expect([...browser.now().open]).toEqual(["src"]);
  expect(names(browser)).toEqual(["src", "CHANGELOG.md", "README.md"]);
  expect(rows(browser)[0]?.children?.map((row) => row.id)).toEqual(["src/seats.ts"]);
});

test("a folder's listing that lands after a parent listed again dropped the folder draws nothing of it", async () => {
  let land: (listed: FolderListing) => void = () => undefined;

  const browser = browseFolders((path) =>
    path === "docs"
      ? new Promise((resolve) => {
          land = resolve;
        })
      : read(path),
  );

  const revealing = browser.reveal("docs/guide.md");
  await settled();
  browser.listed("", listing(folder("src"), file("README.md")));
  land(listing(file("guide.md")));

  expect(await revealing).toBe(false);
  expect(names(browser)).toEqual(["src", "README.md"]);
  expect([...browser.now().listings.keys()]).toEqual([""]);
});

test("a folder that opens onto a single folder becomes one row with it, under the id it had", async () => {
  const browser = browseFolders((path) =>
    path === "" ? Promise.resolve(listing(folder("lone"), file("README.md"))) : read(path),
  );

  await settled();
  expect(rows(browser)[0]).toMatchObject({ id: "lone", label: "lone" });
  browser.setOpen(["lone"]);
  await settled();

  expect(rows(browser)[0]).toMatchObject({
    id: "lone",
    label: "lone/panel",
    children: [{ id: "lone/panel/seats.ts" }],
  });
});

test("a folder that could not be read closes, the single folder of an open one included, and opening it asks again", async () => {
  const asked: string[] = [];

  const browser = browseFolders((path) => {
    asked.push(path);

    if (path === "") return Promise.resolve(listing(folder("lone")));

    return path === "lone" ? read(path) : Promise.resolve(REFUSED);
  });

  await settled();
  browser.setOpen(["lone"]);
  await settled();
  expect([...browser.now().open]).toEqual([]);
  expect(asked).toEqual(["", "lone", "lone/panel"]);
  browser.setOpen(["lone"]);
  await settled();
  expect(asked).toEqual(["", "lone", "lone/panel", "lone/panel"]);
});

test("a root listed again as a refusal takes the tree down to the refusal's words, and a root listed after it draws the tree again", async () => {
  const browser = browseFolders(read);
  await settled();
  const refusal = { notice: "Vespin can no longer reach this repository.", retry: false };
  browser.listed("", refusal);
  expect(browser.now().standing).toEqual({ kind: TREE_STANDING.FAILED, ...refusal });
  browser.listed("", listing(file("README.md")));

  expect(browser.now().standing).toEqual({ kind: TREE_STANDING.DRAWN, cut: false });
  expect(names(browser)).toEqual(["README.md"]);
});
