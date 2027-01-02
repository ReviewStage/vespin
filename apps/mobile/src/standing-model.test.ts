import { IOS_TAB } from "@repo/features/ios-app-links";
import { expect, it } from "vitest";
import { anotherTabInFront, type StandingNavigator, whileStanding } from "./standing-model.js";

type Route = { readonly key: string; readonly name: string };

function navigatorOf(...routes: readonly Route[]) {
  const heard = new Set<() => void>();
  let index = 0;

  const tell = () => {
    for (const listener of heard) listener();
  };

  const navigator: StandingNavigator = {
    getState: () => ({ index, routes }),
    addListener: (_event, listener) => {
      const own = () => listener();
      heard.add(own);

      return () => heard.delete(own);
    },
  };

  return {
    navigator,
    tell,
    heard,
    front: (at: number) => {
      index = at;
      tell();
    },
  };
}

it("holds its subscription under a sheet, and lets go for another page or tab", () => {
  const stack = navigatorOf(
    { key: "chat-1", name: "agents/[id]/index" },
    { key: "task-1", name: "tasks/[id]" },
  );

  const tabs = navigatorOf({ key: "a", name: "(agents)" }, { key: "t", name: "(tasks)" });
  let sheet = false;

  const cover = (covered: boolean) => {
    sheet = covered;
    stack.tell();
  };

  const isFocused = () =>
    !sheet && stack.navigator.getState()?.index === 0 && tabs.navigator.getState()?.index === 0;

  const log: string[] = [];

  const stop = whileStanding(
    {
      navigation: { ...stack.navigator, isFocused },
      tabs: tabs.navigator,
      routeKey: "chat-1",
      tab: IOS_TAB.AGENTS,
    },
    () => {
      log.push("follow");

      return () => {
        log.push("let go");
      };
    },
  );

  cover(true);
  cover(false);
  expect(log).toEqual(["follow"]);

  cover(true);
  stack.front(1);
  expect(log).toEqual(["follow", "let go"]);

  stack.front(0);
  cover(false);
  tabs.front(1);
  expect(log).toEqual(["follow", "let go", "follow", "let go"]);

  tabs.front(0);
  stop();
  expect(log.slice(4)).toEqual(["follow", "let go"]);
  expect(stack.heard.size + tabs.heard.size).toBe(0);
});

it("tells a tab left for another from one a page or sheet covers", () => {
  const tabs = navigatorOf({ key: "tab-1", name: "(agents)" }, { key: "tab-2", name: "(tasks)" });

  expect(anotherTabInFront(tabs.navigator, IOS_TAB.AGENTS)).toBe(false);
  tabs.front(1);
  expect(anotherTabInFront(tabs.navigator, IOS_TAB.AGENTS)).toBe(true);
  expect(anotherTabInFront(undefined, IOS_TAB.AGENTS)).toBe(false);
});
