import { STATUS_TONE } from "@repo/brand/status-tone";

export type MetaReasonTone = typeof STATUS_TONE.ATTENTION | typeof STATUS_TONE.NEUTRAL;

export interface MetaReasonValue {
  readonly words: string;
  readonly tone: MetaReasonTone;
}

const REASON_INK = {
  [STATUS_TONE.ATTENTION]: "font-ui-semibold text-attention",
  [STATUS_TONE.NEUTRAL]: "text-muted-foreground",
} as const satisfies Record<MetaReasonTone, string>;

export function MetaReasonWords({ reason }: { reason: MetaReasonValue }): React.JSX.Element {
  return <span className={REASON_INK[reason.tone]}>{reason.words}</span>;
}

export function MetaReason({ reason }: { reason: MetaReasonValue }): React.JSX.Element {
  return (
    <span className="ui-meta-reason inline-flex min-w-0 flex-none items-center gap-icon-gap-compact text-caption">
      <span className="text-muted-foreground" aria-hidden="true">
        ·
      </span>
      <MetaReasonWords reason={reason} />
    </span>
  );
}
