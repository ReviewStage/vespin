import { cssCustomProperties } from "../../css.js";

export const UPLOAD_METER_PLACE = {
  CHIP: "chip",
  BLOCK: "block",
} as const;

export type UploadMeterPlace = (typeof UPLOAD_METER_PLACE)[keyof typeof UPLOAD_METER_PLACE];

const METER =
  "ui-upload-meter pointer-events-none absolute right-ui-4 bottom-ui-2 left-ui-4 h-attachment-chip-meter overflow-hidden rounded-ui-full bg-fill-strong data-[place=block]:right-ui-8 data-[place=block]:bottom-ui-6 data-[place=block]:left-ui-8";

const METER_FILL = "ui-upload-meter-fill block h-full rounded-ui-full bg-working";

const METER_SHARE =
  "origin-left [transform:scaleX(var(--ui-upload-share,0))] transition-transform duration-(--ui-duration-pane) ease-pane";

function fractionOf(progress: number): number {
  if (!Number.isFinite(progress)) return 0;

  return Math.min(100, Math.max(0, progress)) / 100;
}

export function UploadMeter({
  name,
  progress,
  place,
}: {
  name: string;
  progress?: number | undefined;
  place: UploadMeterPlace;
}): React.JSX.Element {
  const fraction = progress === undefined ? undefined : fractionOf(progress);

  return (
    <span
      className={METER}
      role="progressbar"
      aria-label={`Uploading ${name}`}
      aria-valuemin={fraction === undefined ? undefined : 0}
      aria-valuemax={fraction === undefined ? undefined : 100}
      aria-valuenow={fraction === undefined ? undefined : Math.round(fraction * 100)}
      data-indeterminate={fraction === undefined ? "true" : undefined}
      data-place={place}
    >
      <span
        className={fraction === undefined ? METER_FILL : `${METER_FILL} ${METER_SHARE}`}
        style={
          fraction === undefined
            ? undefined
            : cssCustomProperties({ "--ui-upload-share": fraction })
        }
      />
    </span>
  );
}
