// @vitest-environment jsdom

import { INBOX_VIEW } from "@repo/settings/inbox-view";
import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, expect, test } from "vitest";
import { withQueryClient } from "../testing/copy-feedback.js";
import { type InboxViewChoice, useInboxView } from "./inbox-views.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

let root: Root | undefined;

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  globalThis.localStorage.clear();
});

function drawHolders(count: number): readonly (InboxViewChoice | undefined)[] {
  const drawn: (InboxViewChoice | undefined)[] = Array.from({ length: count }, () => undefined);

  function Holder({ at }: { readonly at: number }): null {
    drawn[at] = useInboxView(undefined, undefined);

    return null;
  }

  root = createRoot(globalThis.document.createElement("div"));
  act(() => {
    root?.render(
      withQueryClient(
        createElement(
          Fragment,
          null,
          ...drawn.map((_, at) => createElement(Holder, { key: at, at })),
        ),
      ),
    );
  });

  return drawn;
}

test("Back to the feed is offered only to the Inbox a member turned from the feed in, never on a direct open or after another Inbox moved the shared view away and back", () => {
  const [inbox, manager] = [0, 1];
  const drawn = drawHolders(2);
  const offered = () => drawn.map((choice) => choice?.toFeed !== undefined);

  const opened = offered();

  act(() => drawn[inbox]?.onView(INBOX_VIEW.FEED));
  act(() => drawn[inbox]?.onView(INBOX_VIEW.FOCUS));
  const turnedFromFeed = offered();

  act(() => drawn[manager]?.onView(INBOX_VIEW.FEED));
  act(() => drawn[manager]?.onView(INBOX_VIEW.FOCUS));
  const elsewhere = offered();

  expect({ opened, turnedFromFeed, elsewhere, view: drawn[inbox]?.view }).toEqual({
    opened: [false, false],
    turnedFromFeed: [true, false],
    elsewhere: [false, true],
    view: INBOX_VIEW.FOCUS,
  });
});
