import { beforeEach, expect, it } from "vitest";
import { createKeptPictures } from "./kept-pictures.js";

const PICTURES = Array.from({ length: 5 }, (_, at) => ({
  uri: `https://vespin.test/picture-${at}`,
  headers: { authorization: "Bearer test" },
}));

const ROW_MOVES = 50;

function createPhone() {
  const files = new Set<string>();
  const running: ((landed: boolean) => void)[] = [];
  const fileAt = (uri: string) => `file://${uri}`;
  let downloads = 0;

  const pictures = createKeptPictures({
    exists: (file) => files.has(file),
    fileOf: (uri) => Promise.resolve(files.has(fileAt(uri)) ? fileAt(uri) : undefined),
    download: ({ uri }) => {
      downloads += 1;

      return new Promise((resolve) => {
        running.push((landed) => {
          if (landed) files.add(fileAt(uri));
          resolve(landed);
        });
      });
    },
  });

  const turn = () => new Promise((resolve) => setTimeout(resolve, 0));

  return {
    files,
    pictures,
    downloads: () => downloads,
    moveRows: async () => {
      for (const picture of PICTURES) void pictures.readAhead(picture);
      await turn();
    },
    settle: async (landed: boolean) => {
      for (const finish of running.splice(0)) finish(landed);
      await turn();
    },
  };
}

let phone = createPhone();

beforeEach(() => {
  phone = createPhone();
});

it("downloads each picture once however often its rows move", async () => {
  await phone.moveRows();
  await phone.settle(true);

  for (let move = 0; move < ROW_MOVES; move += 1) {
    await phone.moveRows();
    await phone.settle(true);
  }

  expect(phone.downloads()).toBe(PICTURES.length);
});

it("shares a download still running with the rows that move meanwhile", async () => {
  await phone.moveRows();
  await phone.moveRows();
  await phone.moveRows();
  await phone.settle(true);

  expect(phone.downloads()).toBe(PICTURES.length);
});

it("downloads a picture again after its download failed", async () => {
  await phone.moveRows();
  await phone.settle(false);
  await phone.moveRows();

  expect(phone.downloads()).toBe(PICTURES.length * 2);
});

it("starts no second download for rows that moved while the failed one ran", async () => {
  await phone.moveRows();
  await phone.moveRows();
  await phone.settle(false);

  expect(phone.downloads()).toBe(PICTURES.length);
});

it("downloads a picture again once it left the disk", async () => {
  await phone.moveRows();
  await phone.settle(true);
  phone.files.clear();
  await phone.moveRows();

  expect(phone.downloads()).toBe(PICTURES.length * 2);
});

it("keeps no path from a download that lands after the pictures were forgotten", async () => {
  await phone.moveRows();
  phone.pictures.forget();
  await phone.settle(true);

  expect(PICTURES.map(({ uri }) => phone.pictures.known(uri))).toEqual(
    PICTURES.map(() => undefined),
  );
});
