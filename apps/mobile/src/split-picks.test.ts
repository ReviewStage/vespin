import { act, createElement } from "react";
import { create } from "react-test-renderer";
import { beforeEach, expect, it, vi } from "vitest";
import {
  type ArrivingNavigation,
  keepPick,
  type UseNextArrivalResult,
  useNextArrival,
  useSplitPicked,
  useSplitPicksSignOut,
} from "./split-picks.js";

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
});

function stack() {
  const heard = new Set<Parameters<ArrivingNavigation["addListener"]>[1]>();

  const navigation: ArrivingNavigation = {
    addListener: (_, listener) => {
      heard.add(listener);

      return () => {
        heard.delete(listener);
      };
    },
  };

  const arrive = () => {
    for (const listener of [...heard]) listener({ data: { closing: false } });
  };

  return { navigation, arrive };
}

it("lets the picked row go at sign-out", async () => {
  let shown: string | undefined;

  function Root({ signedIn }: { readonly signedIn: boolean }) {
    useSplitPicksSignOut(signedIn);
    shown = useSplitPicked("/tasks");

    return null;
  }

  let root: ReturnType<typeof create> | undefined;

  await act(async () => {
    root = create(createElement(Root, { signedIn: true }));
  });
  await act(async () => keepPick("/tasks", "task-1"));
  expect(shown).toBe("task-1");

  await act(async () => root?.update(createElement(Root, { signedIn: false })));
  expect(shown).toBeUndefined();
});

it("applies only the latest waiting selection, and none once unmounted", async () => {
  const { navigation, arrive } = stack();
  const applied: string[] = [];
  let arrival: UseNextArrivalResult | undefined;

  function Root() {
    arrival = useNextArrival(navigation);

    return null;
  }

  let root: ReturnType<typeof create> | undefined;

  await act(async () => {
    root = create(createElement(Root));
  });

  arrival?.wait(() => applied.push("old"));
  arrival?.wait(() => applied.push("new"));
  arrive();
  arrive();
  expect(applied).toEqual(["new"]);

  arrival?.wait(() => applied.push("dropped"));
  arrival?.drop();
  arrive();

  arrival?.wait(() => applied.push("unmounted"));
  await act(async () => root?.unmount());
  arrive();
  expect(applied).toEqual(["new"]);
});
