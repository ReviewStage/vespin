import type { PictureSourceView } from "@repo/features/picture-source-wire";
import { act, createElement } from "react";
import { create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useBuiltPicture } from "./built-picture.js";

const URI = "https://vespin.test/pictures/1";

const OTHER_URI = "https://vespin.test/pictures/2";

const FIRST: PictureSourceView = { uri: URI, headers: { authorization: "Bearer first" } };

const RENEWED: PictureSourceView = { uri: URI, headers: { authorization: "Bearer renewed" } };

type Asked = Parameters<typeof useBuiltPicture>[0];

let mounted: ReactTestRenderer | undefined;
const drawn: (PictureSourceView | undefined)[] = [];

function Picture(asked: Asked) {
  drawn.push(useBuiltPicture(asked));

  return null;
}

async function draw(asked: Asked): Promise<PictureSourceView | undefined> {
  await act(async () => {
    if (mounted === undefined) mounted = create(createElement(Picture, asked));
    else mounted.update(createElement(Picture, asked));
  });

  return drawn.at(-1);
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
});

afterEach(async () => {
  await act(async () => mounted?.unmount());
  mounted = undefined;
  vi.unstubAllGlobals();
});

it("keeps a drawn picture's source when the sign-in expires and when it is renewed", async () => {
  expect(await draw({ uri: URI, fresh: undefined, failed: false })).toBeUndefined();
  expect(await draw({ uri: URI, fresh: FIRST, failed: false })).toBe(FIRST);
  expect(await draw({ uri: URI, fresh: undefined, failed: false })).toBe(FIRST);
  expect(await draw({ uri: URI, fresh: RENEWED, failed: false })).toBe(FIRST);
});

it("drops the source when the address changes or goes away", async () => {
  await draw({ uri: URI, fresh: FIRST, failed: false });
  expect(await draw({ uri: OTHER_URI, fresh: undefined, failed: false })).toBeUndefined();

  await draw({ uri: URI, fresh: FIRST, failed: false });
  expect(await draw({ uri: undefined, fresh: undefined, failed: false })).toBeUndefined();
});

it("builds a failed picture again from the renewed sign-in", async () => {
  await draw({ uri: URI, fresh: FIRST, failed: false });
  await draw({ uri: URI, fresh: undefined, failed: true });
  expect(await draw({ uri: URI, fresh: undefined, failed: false })).toBeUndefined();
  expect(await draw({ uri: URI, fresh: RENEWED, failed: false })).toBe(RENEWED);
});
