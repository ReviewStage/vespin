import {
  formatTrendMove,
  TREND_DIRECTION,
  type TrendDirection,
  trendDirection,
} from "../../admin-format.js";
import { ArrowUpIcon } from "../../icons/lucide-glyphs.js";
import { STATUS_TONE, type StatusTone } from "../../status-tone.js";
import { Badge } from "../badge/badge.js";
import { RollingNumber } from "../rolling-number/rolling-number.js";

const TREND_TONE = {
  [TREND_DIRECTION.UP]: STATUS_TONE.COMPLETE,
  [TREND_DIRECTION.DOWN]: STATUS_TONE.DANGER,
  [TREND_DIRECTION.FLAT]: STATUS_TONE.NEUTRAL,
} as const satisfies Record<TrendDirection, StatusTone>;

export function TrendBadge({
  recent,
  prior,
  text = formatTrendMove({ recent, prior }),
}: {
  recent: number;
  prior: number;
  text?: string | undefined;
}): React.JSX.Element {
  const direction = trendDirection({ recent, prior });

  return (
    <Badge
      tone={TREND_TONE[direction]}
      tinted
      icon={
        direction === TREND_DIRECTION.FLAT ? undefined : (
          <span
            className="inline-flex flex-none [transition:rotate_var(--ui-duration-fast)_var(--ui-motion-roll)] data-[trend=down]:rotate-180"
            data-trend={direction}
            aria-hidden="true"
          >
            <ArrowUpIcon />
          </span>
        )
      }
    >
      <RollingNumber value={prior === 0 ? recent : recent / prior} text={text} countIn />
    </Badge>
  );
}
