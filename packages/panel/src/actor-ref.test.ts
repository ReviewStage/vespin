// @vitest-environment jsdom

import { ACTOR_KIND } from "@repo/ui/actor-model";
import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { ACTOR_SIZE, ActorMark } from "./actor-ref.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

const ADA = {
  kind: ACTOR_KIND.PERSON,
  userId: "user-ada",
  name: "Ada Lovelace",
  pictureUrl: "https://avatars.githubusercontent.com/u/9919?v=4",
  you: false,
} as const;

test("a person drawn at two sizes asks for one picture, so a picture loaded at one size is already there at the other", () => {
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);

  act(() =>
    root.render(
      createElement(
        Fragment,
        null,
        createElement(ActorMark, { actor: ADA, size: ACTOR_SIZE.INLINE }),
        createElement(ActorMark, { actor: ADA, size: ACTOR_SIZE.CARD }),
      ),
    ),
  );

  const addresses = [...container.querySelectorAll("img")].map((img) => img.getAttribute("src"));
  expect(addresses).toHaveLength(2);
  expect(new Set(addresses).size).toBe(1);
});
