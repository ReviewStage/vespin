// @vitest-environment jsdom

import { LIVE_READ } from "@repo/features/live-wire";
import { VIEW_CHOICE_KEY, type ViewChoiceWrite } from "@repo/features/view-choice-wire";
import { ACT_KIND } from "@repo/host/acts";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { fakeActPort, fakeAppBridge } from "./testing/app-bridge.js";
import { signedInAs } from "./testing/app-state.js";
import { withQueryClient, writeAppState } from "./testing/copy-feedback.js";
import { type AccountChoice, useAccountChoice } from "./view-choices.js";

const KEY = VIEW_CHOICE_KEY.SIDEBAR_FOLDED_GROUPS;

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
});

test("a second change made before the host draws the first starts from the first, and one that undoes it is sent", async () => {
  const sent: ViewChoiceWrite["value"][] = [];
  const answer = Promise.withResolvers<object>();
  fakeAppBridge({});
  fakeActPort({
    [ACT_KIND.VIEW_CHOICE_WRITE]: ({ value }) => {
      sent.push(value);

      return answer.promise;
    },
  });
  const state = signedInAs({ id: "dana", email: "dana@example.com", name: "Dana" });
  writeAppState({ ...state, [LIVE_READ.VIEW_CHOICES]: { dana: { rows: [] } } });

  let choice: AccountChoice<typeof KEY> | undefined;

  function Reader(): null {
    choice = useAccountChoice(KEY, null, [], false, [undefined, () => undefined]);

    return null;
  }

  root = createRoot(document.createElement("div"));
  await act(async () => root?.render(withQueryClient(createElement(Reader))));

  await act(async () => {
    choice?.change((held) => [...held, "a"]);
    choice?.change((held) => [...held, "b"]);
    choice?.choose([]);
  });

  expect(sent).toEqual([["a"], ["a", "b"], []]);
  await act(async () => answer.resolve({}));
});
