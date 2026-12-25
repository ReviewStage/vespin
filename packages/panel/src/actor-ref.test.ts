// @vitest-environment jsdom

import { LINK_DESTINATION, type ReadLink } from "@repo/features/link-grammar";
import { ACTOR_KIND, ACTOR_STATE, APP_ACTOR, slackPersonActor } from "@repo/ui/actor-model";
import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { ACTOR_SIZE, ActorMark, ActorRef, actorCard, commentAuthor } from "./actor-ref.js";
import { OpenLinkProvider } from "./tasks/use-open-link.js";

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

test("a Slack guest with a Slack profile picture renders that image in ActorMark and commentAuthor", () => {
  const picture = "https://avatars.slack-edge.com/2026-12-01/hunter_72.png";
  const guest = slackPersonActor({ name: "Hunter", picture });

  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);

  act(() => root.render(createElement(ActorMark, { actor: guest, size: ACTOR_SIZE.INLINE })));

  const img = container.querySelector("img");
  expect(img?.getAttribute("src")).toBe(picture);
  expect(commentAuthor(guest)).toMatchObject({ name: "Hunter", picture });
});

test("pressing a Manager's face or name opens the Manager, as a person's face opens the person", () => {
  const manager = {
    kind: ACTOR_KIND.AGENT,
    agentId: "manager-1",
    name: "Release manager",
    provider: undefined,
    state: ACTOR_STATE.REST,
    face: { character: "cat", color: "purple", emoji: "💬" },
  } as const;

  const opened: ReadLink["place"][] = [];
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);

  act(() =>
    root.render(
      createElement(
        OpenLinkProvider,
        { value: (link: ReadLink) => opened.push(link.place) },
        createElement(ActorRef, { actor: manager, size: ACTOR_SIZE.CARD, faceOnly: true }),
        createElement(ActorRef, { actor: manager, nameOnly: true }),
      ),
    ),
  );

  const presses = [...container.querySelectorAll("button")];
  expect(presses).toHaveLength(2);

  for (const press of presses) act(() => press.click());

  const place = { kind: LINK_DESTINATION.AGENT, agentId: "manager-1" };
  expect(opened).toEqual([place, place]);
});

test("the Vespin chip has no hover card, while a person's still does", () => {
  expect(actorCard(APP_ACTOR)).toBeUndefined();
  expect(actorCard(ADA)).toBeDefined();
});
