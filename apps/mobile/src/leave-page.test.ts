import { act, createElement } from "react";
import { create } from "react-test-renderer";
import { expect, it, vi } from "vitest";
import { useLeavePage } from "./leave-page.js";

it("leaves a page that is open, and nothing once it has closed", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const goBack = vi.fn();
  let leavePage: ReturnType<typeof useLeavePage> | undefined;

  function Page() {
    leavePage = useLeavePage();

    return null;
  }

  const page = await act(async () => create(createElement(Page)));

  leavePage?.(goBack);
  expect(goBack).toHaveBeenCalledTimes(1);

  await act(async () => page.unmount());
  leavePage?.(goBack);
  expect(goBack).toHaveBeenCalledTimes(1);
});
