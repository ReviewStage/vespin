import {
  BUTTON_VARIANT,
  Button,
  GAP,
  Inline,
  RollingNumber,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  TrendBadge,
} from "@repo/ui";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const TOTAL = 12;

const SPEND = [1_204.5, 986.2, 62.04] as const;

const USD = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

function RollingNumbers(): React.JSX.Element {
  const [done, setDone] = useState(8);
  const [range, setRange] = useState(0);
  const spend = SPEND[range % SPEND.length] ?? SPEND[0];

  return (
    <>
      <CatalogSection id="rolling-number-count" title="A count that ticks">
        <Inline gap={GAP.CONTROL}>
          <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
            <RollingNumber value={done} /> of <RollingNumber value={TOTAL} /> done
          </Text>
          <Button
            variant={BUTTON_VARIANT.OUTLINE}
            onClick={() => setDone((now) => Math.max(0, now - 1))}
          >
            Back one
          </Button>
          <Button
            variant={BUTTON_VARIANT.OUTLINE}
            onClick={() => setDone((now) => Math.min(TOTAL, now + 1))}
          >
            On one
          </Button>
        </Inline>
      </CatalogSection>
      <CatalogSection id="rolling-number-formatted" title="A formatted figure">
        <Inline gap={GAP.CONTROL}>
          <Text variant={TEXT_VARIANT.FIGURE}>
            <RollingNumber value={spend} text={USD.format(spend)} countIn />
          </Text>
          <Button variant={BUTTON_VARIANT.OUTLINE} onClick={() => setRange((now) => now + 1)}>
            Next figure
          </Button>
        </Inline>
      </CatalogSection>
      <CatalogSection id="rolling-number-trend" title="A trend against a figure before it">
        <Inline gap={GAP.CONTROL}>
          <TrendBadge recent={112} prior={100} />
          <TrendBadge recent={79} prior={100} />
          <TrendBadge recent={100} prior={100} />
        </Inline>
      </CatalogSection>
    </>
  );
}

export const ROLLING_NUMBER_EXAMPLE: Example = {
  id: "rolling-number",
  title: "Rolling number",
  Render: RollingNumbers,
};
