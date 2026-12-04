import { FIRING_MARK, type FiringMark } from "@repo/features/automation-firing-mark";
import { GLYPH, type Glyph } from "./glyph.js";
import { INTEGRATION_MARK_ASSET, type IntegrationMarkAsset } from "./integration-marks.js";

export interface FiringLook {
  readonly symbol: Glyph;
  readonly mark?: IntegrationMarkAsset | undefined;
}

const FIRING_GLYPH = {
  [FIRING_MARK.SCHEDULE]: GLYPH.SCHEDULE_TRIGGER,
  [FIRING_MARK.WEBHOOK]: GLYPH.WEBHOOK,
  [FIRING_MARK.MANUAL]: GLYPH.RUN,
} as const;

export function firingLook(mark: FiringMark): FiringLook {
  if (mark.kind === FIRING_MARK.PROVIDER) {
    return { symbol: GLYPH.AUTOMATION, mark: INTEGRATION_MARK_ASSET[mark.provider] };
  }

  return { symbol: FIRING_GLYPH[mark.kind] };
}
