import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { CARD_HOVER, CARD_LOOK, Card, CardBody, CardFooter, CardHeader } from "./card.js";

test("a card marks itself selected only when it is", () => {
  const drawn = (selected: boolean) =>
    renderToStaticMarkup(
      createElement(Card, { hover: CARD_HOVER.LIFT, selected, children: "Medium" }),
    );

  expect(drawn(true)).toContain('data-selected="true"');
  expect(drawn(false)).not.toContain('data-selected="');
});

test("a card's header titles it with a heading at the level asked for", () => {
  expect(renderToStaticMarkup(createElement(CardHeader, { title: "Triage" }))).toMatch(
    /<h3[^>]*>Triage<\/h3>/,
  );

  expect(
    renderToStaticMarkup(createElement(CardHeader, { title: "Triage", titleAs: "h2" })),
  ).toMatch(/<h2[^>]*>Triage<\/h2>/);
});

test("a tray draws its footer under the card, not on it", () => {
  const drawn = renderToStaticMarkup(
    createElement(Card, {
      look: CARD_LOOK.TRAY,
      children: [
        createElement(CardFooter, { key: "footer" }, "Started"),
        createElement(CardBody, { key: "body", children: "142 tickets" }),
      ],
    }),
  );

  expect(drawn).toMatch(/<div class="ui-card-on-tray[^>]*><div[^>]*>142 tickets<\/div><\/div>/);
  expect(drawn).toMatch(/Started<\/div><\/div><\/div>$/);
});
