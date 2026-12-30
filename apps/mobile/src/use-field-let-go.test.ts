import { act, createElement } from "react";
import { create } from "react-test-renderer";
import { expect, it, vi } from "vitest";
import { useFieldLetGo } from "./use-field-let-go.js";

async function coverAndUncover(startsFocused: boolean) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  let focused = startsFocused;

  const field = {
    current: {
      focused: () => focused,
      focus: () => {
        focused = true;
      },
      blur: () => {
        focused = false;
      },
    },
  };

  function Page({ covered }: { readonly covered: boolean }) {
    useFieldLetGo(field, covered);

    return null;
  }

  const page = await act(async () => create(createElement(Page, { covered: false })));
  const seen = [focused];

  for (const covered of [true, false]) {
    await act(async () => page.update(createElement(Page, { covered })));
    seen.push(focused);
  }

  return seen;
}

it("lets go of a focused field while it is covered, and gives its focus back after", async () => {
  expect(await coverAndUncover(true)).toEqual([true, false, true]);
});

it("leaves a field that had no focus alone", async () => {
  expect(await coverAndUncover(false)).toEqual([false, false, false]);
});
