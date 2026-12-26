// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, test } from "vitest";
import {
  ASYNC_ACTION_STAGE,
  type AsyncAction,
  rejectionWords,
  useAsyncAction,
} from "./use-async-action.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

interface Harness<Refusal> {
  readonly current: () => AsyncAction<Refusal>;
  readonly rerender: (unanswered: (cause: unknown) => Refusal) => void;
}

let mountedRoot: Root | undefined;

afterEach(() => {
  act(() => {
    mountedRoot?.unmount();
  });
  mountedRoot = undefined;
});

function mountHook<Refusal = string>(
  initialUnanswered: (cause: unknown) => Refusal,
): Harness<Refusal> {
  let latest: AsyncAction<Refusal> | undefined;

  function Probe({ unanswered }: { readonly unanswered: (cause: unknown) => Refusal }): null {
    latest = useAsyncAction(unanswered);

    return null;
  }

  mountedRoot = createRoot(document.createElement("div"));

  const rerender = (unanswered: (cause: unknown) => Refusal) => {
    act(() => {
      mountedRoot?.render(createElement(Probe, { unanswered }));
    });
  };

  rerender(initialUnanswered);

  return {
    current: () => {
      if (latest === undefined) throw new Error("Hook did not render");

      return latest;
    },
    rerender,
  };
}

describe("rejectionWords", () => {
  test("reads the message of an Error and stringifies any other cause", () => {
    expect(rejectionWords(new Error("Timed out"))).toBe("Timed out");
    expect(rejectionWords("Offline")).toBe("Offline");
    expect(rejectionWords(404)).toBe("404");
  });
});

describe("useAsyncAction", () => {
  test("starts idle with no refusal", () => {
    const hook = mountHook(rejectionWords);

    expect(hook.current().state).toEqual({ stage: ASYNC_ACTION_STAGE.IDLE });
    expect(hook.current().running).toBe(false);
    expect(hook.current().refusal).toBeUndefined();
  });

  test("tracks a pending promise, ignores concurrent runs, and returns to idle on success", async () => {
    const hook = mountHook(rejectionWords);
    const pending = Promise.withResolvers<string | undefined>();
    let firstResult: Promise<boolean> | undefined;

    act(() => {
      firstResult = hook.current().run(() => pending.promise);
    });

    expect(hook.current().state).toEqual({ stage: ASYNC_ACTION_STAGE.RUNNING });
    expect(hook.current().running).toBe(true);
    expect(hook.current().refusal).toBeUndefined();

    let secondRan = false;
    let secondResult: boolean | undefined;

    await act(async () => {
      secondResult = await hook.current().run(() => {
        secondRan = true;

        return Promise.resolve(undefined);
      });
    });

    expect(secondRan).toBe(false);
    expect(secondResult).toBe(false);

    await act(async () => {
      pending.resolve(undefined);
      expect(await firstResult).toBe(true);
    });

    expect(hook.current().state).toEqual({ stage: ASYNC_ACTION_STAGE.IDLE });
    expect(hook.current().running).toBe(false);
    expect(hook.current().refusal).toBeUndefined();
  });

  test("records a refusal when the promise resolves to a refusal value", async () => {
    const hook = mountHook(rejectionWords);
    let ok: boolean | undefined;

    await act(async () => {
      ok = await hook.current().run(() => Promise.resolve("Permission denied"));
    });

    expect(ok).toBe(false);
    expect(hook.current().state).toEqual({
      stage: ASYNC_ACTION_STAGE.REFUSED,
      refusal: "Permission denied",
    });
    expect(hook.current().running).toBe(false);
    expect(hook.current().refusal).toBe("Permission denied");
  });

  test("maps rejections and synchronous throws through the latest unanswered handler", async () => {
    const hook = mountHook((cause) => `v1:${rejectionWords(cause)}`);
    hook.rerender((cause) => `v2:${rejectionWords(cause)}`);

    let rejectedOk: boolean | undefined;

    await act(async () => {
      rejectedOk = await hook.current().run(() => Promise.reject(new Error("Network lost")));
    });

    expect(rejectedOk).toBe(false);
    expect(hook.current().refusal).toBe("v2:Network lost");

    let thrownOk: boolean | undefined;

    await act(async () => {
      thrownOk = await hook.current().run(() => {
        throw new Error("Bad state");
      });
    });

    expect(thrownOk).toBe(false);
    expect(hook.current().refusal).toBe("v2:Bad state");
  });

  test("stays idle and resolves true when the act returns undefined synchronously", async () => {
    const hook = mountHook(rejectionWords);

    act(() => {
      hook.current().refuse("Old error");
    });

    expect(hook.current().refusal).toBe("Old error");

    let ok: boolean | undefined;

    await act(async () => {
      ok = await hook.current().run(() => undefined);
    });

    expect(ok).toBe(true);
    expect(hook.current().state).toEqual({ stage: ASYNC_ACTION_STAGE.IDLE });
    expect(hook.current().refusal).toBeUndefined();
  });

  test("applies refuse and clear while idle and ignores them while running", async () => {
    const hook = mountHook(rejectionWords);

    act(() => {
      hook.current().refuse("Manual refusal");
    });

    expect(hook.current().refusal).toBe("Manual refusal");

    act(() => {
      hook.current().clear();
    });

    expect(hook.current().state).toEqual({ stage: ASYNC_ACTION_STAGE.IDLE });

    const pending = Promise.withResolvers<string | undefined>();
    let result: Promise<boolean> | undefined;

    act(() => {
      result = hook.current().run(() => pending.promise);
    });

    act(() => {
      hook.current().refuse("Ignored while running");
      hook.current().clear();
    });

    expect(hook.current().running).toBe(true);
    expect(hook.current().refusal).toBeUndefined();

    await act(async () => {
      pending.resolve(undefined);
      expect(await result).toBe(true);
    });
  });
});
