import {
  INTEGRATION_NAME,
  INTEGRATION_PROVIDER,
  type IntegrationProvider,
} from "@repo/features/integration-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { ProductMark } from "../../marks/product-mark.js";
import { ProviderMark } from "../../marks/provider-mark.js";

const HUB = "hub";

const ROWS: readonly (readonly (IntegrationProvider | typeof HUB)[])[] = [
  [INTEGRATION_PROVIDER.NEON, INTEGRATION_PROVIDER.STRIPE, INTEGRATION_PROVIDER.GOOGLE_CALENDAR],
  [
    INTEGRATION_PROVIDER.GRANOLA,
    INTEGRATION_PROVIDER.LINEAR,
    INTEGRATION_PROVIDER.NOTION,
    INTEGRATION_PROVIDER.RESEND,
  ],
  [
    INTEGRATION_PROVIDER.VERCEL,
    INTEGRATION_PROVIDER.GITHUB,
    HUB,
    INTEGRATION_PROVIDER.SLACK,
    INTEGRATION_PROVIDER.POSTHOG,
  ],
  [
    INTEGRATION_PROVIDER.GMAIL,
    INTEGRATION_PROVIDER.SENTRY,
    INTEGRATION_PROVIDER.SUPABASE,
    INTEGRATION_PROVIDER.GOOGLE_DRIVE,
  ],
  [INTEGRATION_PROVIDER.MERCURY, INTEGRATION_PROVIDER.YCOMBINATOR, INTEGRATION_PROVIDER.EXECUTOR],
];

const NAMES = ROWS.flat()
  .filter((tile) => tile !== HUB)
  .map((provider) => INTEGRATION_NAME[provider])
  .join(", ");

export function IntegrationsScene(): React.JSX.Element {
  return (
    <div
      className="ui-landing-scene ui-landing-integrations"
      role="img"
      aria-label={`${PRODUCT_NAME}'s mark among those of ${NAMES}`}
    >
      {ROWS.map((row) => (
        <div key={row.join()} className="ui-landing-integrations-row">
          {row.map((tile) => (
            <span
              key={tile}
              className="ui-landing-integrations-tile"
              data-hub={tile === HUB || undefined}
            >
              {tile === HUB ? <ProductMark inherit /> : <ProviderMark provider={tile} />}
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}
