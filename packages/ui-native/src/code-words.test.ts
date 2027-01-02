import { act, createElement } from "react";
import { create, type ReactTestRenderer } from "react-test-renderer";
import { beforeEach, expect, it, vi } from "vitest";
import type { CodeRun } from "./code-runs-model.js";
import { CodeWords } from "./code-words.js";

const CODE = 'echo "hi" now';

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
});

function drawn(runs: readonly CodeRun[]) {
  let tree: ReactTestRenderer | undefined;

  act(() => {
    tree = create(
      createElement(CodeWords, { code: CODE, runs, syntax: ["red", "blue"], modifiers: [] }),
    );
  });

  return tree?.toJSON();
}

it("draws code of many colors as one native text", () => {
  expect(
    drawn([
      [0, 4, 0],
      [5, 4, 1],
    ]),
  ).toMatchObject({
    type: "NativeText",
    props: {
      modifiers: [
        {
          $type: "vespinCodeWords",
          pieces: [
            { text: "echo", ink: "red" },
            { text: " " },
            { text: '"hi"', ink: "blue" },
            { text: " now" },
          ],
        },
      ],
    },
    children: [CODE],
  });
});

it("draws code with no colors as its plain words", () => {
  expect(drawn([])).toMatchObject({ props: { modifiers: [] }, children: [CODE] });
});
