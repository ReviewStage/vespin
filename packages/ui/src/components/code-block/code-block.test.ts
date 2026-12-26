// @vitest-environment jsdom

import { act, createElement } from "react";
import { expect, test } from "vitest";
import { mount } from "../../testing/mount.js";
import { CodeBlock, CodeBlockCopyButton } from "./code-block.js";

const CODE = "$ pnpm install";
const COMMAND = "pnpm install";

async function copiedFrom(text: string | undefined): Promise<readonly string[]> {
  const copied: string[] = [];

  const block = mount(
    createElement(CodeBlock, {
      code: CODE,
      children: createElement(CodeBlockCopyButton, {
        text,
        copy: async (words: string) => {
          copied.push(words);
        },
      }),
    }),
  );

  await act(async () => block.querySelector("button")?.click());

  return copied;
}

test("a block's copy button copies the block's code, or the text it was given", async () => {
  expect(await copiedFrom(undefined)).toEqual([CODE]);
  expect(await copiedFrom(COMMAND)).toEqual([COMMAND]);
});
