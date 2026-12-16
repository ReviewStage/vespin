import { expect, it } from "vitest";
import { createLoaderPicture, type LoaderPictureSeam } from "./loader-picture.js";

const PNG_HEAD = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const SOURCE_URL = "https://vespin.dev/api/pictures/1";

const CACHE_PATH = "/cache/expo-image/80650ee1c395f0edb8c68cfec27820b9";

const DIGEST = "23388109edb6765bee89fc725af5ad83e2b450a4ee2c4bfc1a5b0c73d365f55a";

function deferred() {
  let resolve!: () => void;
  let reject!: (cause: unknown) => void;

  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });

  return { promise, resolve, reject };
}

function createFixture(options?: { readonly failCopy?: Error }) {
  const existing = new Set<string>();

  const pendingCopies: Array<{
    readonly sourceUri: string;
    readonly destinationUri: string;
    readonly overwrite: boolean;
    readonly gate: ReturnType<typeof deferred>;
  }> = [];

  const seam: LoaderPictureSeam = {
    cachePath: async () => CACHE_PATH,
    readHead: async () => PNG_HEAD,
    extensionOf: (type) => (type === "image/png" ? "png" : undefined),
    digest: async () => DIGEST,
    namedUri: (folderName, fileName) => `file:///cache/${folderName}/${fileName}`,
    exists: (uri) => existing.has(uri),
    copy: async (sourceUri, destinationUri, copyOptions) => {
      const gate = deferred();

      pendingCopies.push({
        sourceUri,
        destinationUri,
        overwrite: copyOptions?.overwrite === true,
        gate,
      });

      await gate.promise;

      if (options?.failCopy !== undefined) throw options.failCopy;

      if (existing.has(destinationUri) && copyOptions?.overwrite !== true) {
        throw new Error(
          `“80650ee1c395f0edb8c68cfec27820b9” couldn’t be copied to “loaded-${DIGEST}” because an item with the same name already exists.`,
        );
      }

      existing.add(destinationUri);
    },
  };

  return {
    loaderPicture: createLoaderPicture(seam),
    existing,
    pendingCopies,
  };
}

it("awaits the copy and deduplicates concurrent copies to the same loaded destination", async () => {
  const fixture = createFixture();
  const expectedUri = `file:///cache/loaded-${DIGEST}/Screenshot.png`;

  const first = fixture.loaderPicture(SOURCE_URL, "Screenshot");
  const second = fixture.loaderPicture(SOURCE_URL, "Screenshot");

  let firstSettled = false;
  void first.then(() => {
    firstSettled = true;
  });

  for (let tick = 0; tick < 10; tick += 1) await Promise.resolve();

  expect(firstSettled).toBe(false);
  expect(fixture.pendingCopies).toHaveLength(1);
  expect(fixture.pendingCopies[0]?.overwrite).toBe(true);

  for (const copy of fixture.pendingCopies) copy.gate.resolve();

  const [firstUri, secondUri] = await Promise.all([first, second]);

  expect(firstUri).toBe(expectedUri);
  expect(secondUri).toBe(expectedUri);
  expect(fixture.existing.has(expectedUri)).toBe(true);
});

it("propagates copy failures through the returned promise and allows a retry", async () => {
  const copyError = new Error("disk full");
  let shouldFail = true;
  const existing = new Set<string>();

  const seam: LoaderPictureSeam = {
    cachePath: async () => CACHE_PATH,
    readHead: async () => PNG_HEAD,
    extensionOf: (type) => (type === "image/png" ? "png" : undefined),
    digest: async () => DIGEST,
    namedUri: (folderName, fileName) => `file:///cache/${folderName}/${fileName}`,
    exists: (uri) => existing.has(uri),
    copy: async (_sourceUri, destinationUri) => {
      if (shouldFail) throw copyError;
      existing.add(destinationUri);
    },
  };

  const loaderPicture = createLoaderPicture(seam);

  await expect(loaderPicture(SOURCE_URL, "Screenshot")).rejects.toBe(copyError);

  shouldFail = false;

  const expectedUri = `file:///cache/loaded-${DIGEST}/Screenshot.png`;
  expect(await loaderPicture(SOURCE_URL, "Screenshot")).toBe(expectedUri);
  expect(existing.has(expectedUri)).toBe(true);
});

it("names the loaded file after an option caption that holds a path separator", async () => {
  const fixture = createFixture();

  const loaded = fixture.loaderPicture(SOURCE_URL, "Before: Needs you / New");

  for (let tick = 0; tick < 10; tick += 1) await Promise.resolve();

  for (const copy of fixture.pendingCopies) copy.gate.resolve();

  expect(await loaded).toBe(`file:///cache/loaded-${DIGEST}/Before_ Needs you _ New.png`);
});
