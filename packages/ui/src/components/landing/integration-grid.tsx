import {
  INTEGRATION_NAME,
  INTEGRATION_PROVIDER,
  type IntegrationProvider,
} from "@repo/features/integration-wire";
import { ProductMark } from "../../marks/product-mark.js";
import { PROVIDER_MARK_SIZE, ProviderMark } from "../../marks/provider-mark.js";

const LOGOS = [
  INTEGRATION_PROVIDER.NOTION,
  INTEGRATION_PROVIDER.STRIPE,
  INTEGRATION_PROVIDER.POSTHOG,
  INTEGRATION_PROVIDER.LINEAR,
  INTEGRATION_PROVIDER.SENTRY,
  INTEGRATION_PROVIDER.SUPABASE,
  INTEGRATION_PROVIDER.MERCURY,
  INTEGRATION_PROVIDER.EXECUTOR,
  INTEGRATION_PROVIDER.NEON,
  INTEGRATION_PROVIDER.GOOGLE_CALENDAR,
  INTEGRATION_PROVIDER.SLACK,
  INTEGRATION_PROVIDER.GITHUB,
  INTEGRATION_PROVIDER.GOOGLE_DRIVE,
  INTEGRATION_PROVIDER.GMAIL,
  INTEGRATION_PROVIDER.VERCEL,
  INTEGRATION_PROVIDER.GRANOLA,
  INTEGRATION_PROVIDER.RESEND,
  INTEGRATION_PROVIDER.YCOMBINATOR,
] as const satisfies readonly IntegrationProvider[];

const COLUMNS = 9;

type Slot = { column: number; row: number; center: boolean };

const SLOTS: readonly Slot[] = [COLUMNS - 2, COLUMNS, COLUMNS - 2].flatMap((count, line) =>
  Array.from({ length: count }, (_, i) => {
    const column = i - (count - 1) / 2;
    const row = line - 1;

    return { column, row, center: row === 0 && column === 0 };
  }),
);

const OUTER = SLOTS.filter((slot) => !slot.center);

function logoAt(slot: Slot): IntegrationProvider {
  return LOGOS[OUTER.indexOf(slot) % LOGOS.length] ?? LOGOS[0];
}

export function IntegrationGrid(): React.JSX.Element {
  return (
    <div
      className="ui-ig"
      role="img"
      aria-label={`Integrates with ${LOGOS.map((logo) => INTEGRATION_NAME[logo]).join(", ")}`}
    >
      {SLOTS.map((slot) => (
        <span
          key={`${slot.row} ${slot.column}`}
          className={slot.center ? "ui-ig-tile ui-ig-tile--center" : "ui-ig-tile"}
          data-column={slot.column}
          data-row={slot.row}
          aria-hidden="true"
        >
          {slot.center ? (
            <span className="ui-ig-mark">
              <ProductMark inherit />
            </span>
          ) : (
            <span className="ui-ig-logo">
              <ProviderMark provider={logoAt(slot)} size={PROVIDER_MARK_SIZE.TILE} />
            </span>
          )}
        </span>
      ))}
    </div>
  );
}
