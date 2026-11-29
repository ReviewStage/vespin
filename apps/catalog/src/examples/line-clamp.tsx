/**
 * line-clamp.tsx -- words stopped at six lines with Show more under them, and words that fit standing whole with none.
 */

import { LineClamp, Text } from "@repo/ui";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const LONG = [
  "The release branch is cut and every check on it passed.",
  "The invitations fix is still in review: it expires an invitation after a week, and its migration backfills the expiry for every open one.",
  "The desktop build is signed and notarized, and its update manifest names the new version.",
  "The iOS build is waiting on TestFlight's review, which usually takes a few hours.",
  "The web app deploys from main on merge, so it goes out first.",
  "Once the invitations fix lands, I will tag the release and write its changelog.",
  "If it does not land by tonight, I will cut the release without it and follow up next week.",
];

function LineClamps(): React.JSX.Element {
  return (
    <>
      <CatalogSection
        id="line-clamp-long"
        title="Words past six lines stop there, Show more under them"
      >
        <div className="catalog-frame">
          <LineClamp>
            {LONG.map((line) => (
              <Text key={line}>{line}</Text>
            ))}
          </LineClamp>
        </div>
      </CatalogSection>
      <CatalogSection id="line-clamp-short" title="Words that fit stand whole, with no Show more">
        <div className="catalog-frame">
          <LineClamp>
            <Text>The release branch is cut and every check on it passed.</Text>
          </LineClamp>
        </div>
      </CatalogSection>
    </>
  );
}

export const LINE_CLAMP_EXAMPLE: Example = {
  id: "line-clamp",
  title: "Line clamp",
  Render: LineClamps,
};
