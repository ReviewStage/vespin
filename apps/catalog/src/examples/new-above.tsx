/**
 * new-above.tsx -- a feed that keeps the card being read where it stood as cards land above it, with the "↑ N new" pill that counts them: scroll down, land a card, and the card read stays put while the pill says what came.
 */

import {
  AVATAR_SIZE,
  Avatar,
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  ChannelMessage,
  FeedCard,
  List,
  ListRow,
  NEW_ITEMS_TOWARD,
  NewAboveFrame,
  NewItemsPill,
  ScrollArea,
  Text,
  useNewAbove,
} from "@repo/ui";
import { useRef, useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

/** The places the feed's first cards stand for, first to last. */
const PLACES = [
  "Expire invitations after a week",
  "Release manager",
  "Retry a failed webhook",
  "Move billing to the 1st",
  "Fix the refresh on wake",
  "Draw the pill over the feed",
];

const ADA_AVATAR = <Avatar name="Ada Lovelace" size={AVATAR_SIZE.CARD} decorative />;

/** One card of the feed, standing for `place`, its key worn on its box as the feed reads it. */
function Card({ place }: { place: string }): React.JSX.Element {
  return (
    <div data-place-key={place}>
      <FeedCard place={place} onOpenPlace={() => {}}>
        <ChannelMessage avatar={ADA_AVATAR} name="Ada Lovelace">
          <Text>Should this land before the release, or after it?</Text>
        </ChannelMessage>
      </FeedCard>
    </div>
  );
}

/** A feed in a short scroller, and a press that lands a card at its top. */
function Feed(): React.JSX.Element {
  const scroller = useRef<HTMLDivElement>(null);
  const [places, setPlaces] = useState(PLACES);
  const newAbove = useNewAbove({ scroller, keys: places, narrowing: false });
  const land = () => setPlaces((was) => [`A new thread ${was.length - PLACES.length + 1}`, ...was]);

  return (
    <div className="catalog-stack">
      <div>
        <Button variant={BUTTON_VARIANT.OUTLINE} size={BUTTON_SIZE.COMPACT} onClick={land}>
          Land a card above
        </Button>
      </div>
      <div className="catalog-new-above-frame">
        <NewItemsPill toward={NEW_ITEMS_TOWARD.UP} {...newAbove} />
        <div ref={scroller} className="catalog-new-above-scroller">
          <div className="catalog-new-above-cards">
            {places.map((place) => (
              <Card key={place} place={place} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/** A list's first rows, first to last, many enough that it scrolls. */
const ROWS = Array.from({ length: 40 }, (_, at) => `Thread ${String(40 - at)}`);

/** A long list read from its top, drawing only the rows near the view, in a short scroller its frame floats "↑ N new" over, and a press that lands a row at its top. */
function Rows(): React.JSX.Element {
  const scroller = useRef<HTMLDivElement>(null);
  const [rows, setRows] = useState(ROWS);

  const land = () =>
    setRows((was) => [`New thread ${String(was.length - ROWS.length + 1)}`, ...was]);

  return (
    <div className="catalog-stack">
      <div>
        <Button variant={BUTTON_VARIANT.OUTLINE} size={BUTTON_SIZE.COMPACT} onClick={land}>
          Land a row above
        </Button>
      </div>
      <div className="catalog-new-above-frame">
        <NewAboveFrame scroller={scroller} newAbove={{ keys: rows, narrowing: false }}>
          <ScrollArea ref={scroller}>
            <List
              label="Threads"
              run={{
                scroller,
                keys: rows,
                estimate: 44,
                row: (index, place) => (
                  <ListRow key={rows[index]} place={place} title={rows[index] ?? ""} />
                ),
              }}
            />
          </ScrollArea>
        </NewAboveFrame>
      </div>
    </div>
  );
}

function NewAbove(): React.JSX.Element {
  return (
    <>
      <CatalogSection
        id="new-above-feed"
        title="Scrolled down, a card landing above leaves the card read where it stood, and the pill says so"
      >
        <div className="catalog-frame">
          <Feed />
        </div>
      </CatalogSection>
      <CatalogSection
        id="new-above-rows"
        title="A long list scrolled down, a row landing above leaves the row read where it stood, and its frame's pill says so"
      >
        <div className="catalog-frame">
          <Rows />
        </div>
      </CatalogSection>
      <CatalogSection id="new-above-pill" title="The pill, three cards landed above">
        <div className="catalog-frame">
          <div className="catalog-new-above-frame catalog-new-above-frame-short">
            <NewItemsPill toward={NEW_ITEMS_TOWARD.UP} count={3} onShow={() => {}} />
          </div>
        </div>
      </CatalogSection>
      <CatalogSection
        id="new-above-pill-named"
        title="The pills naming where they go: replies landed on two threads above, and on one below"
      >
        <div className="catalog-frame">
          <div className="catalog-new-above-frame catalog-new-above-frame-pair">
            <NewItemsPill
              toward={NEW_ITEMS_TOWARD.UP}
              count={2}
              subject="Release manager"
              onShow={() => {}}
            />
            <NewItemsPill
              toward={NEW_ITEMS_TOWARD.DOWN}
              count={1}
              subject="Move billing to the 1st"
              onShow={() => {}}
            />
          </div>
        </div>
      </CatalogSection>
    </>
  );
}

export const NEW_ABOVE_EXAMPLE: Example = {
  id: "new-above",
  title: "New above",
  Render: NewAbove,
};
