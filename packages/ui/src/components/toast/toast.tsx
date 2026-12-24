import { Toast as BaseToast, type ToastObject } from "@base-ui/react/toast";
import { Duration } from "effect";
import { memo, type ReactNode } from "react";
import { AlertIcon } from "../../icons/lucide-glyphs.js";
import { StepDoneIcon } from "../../icons/step-glyphs.js";
import { type MarkProvider, PROVIDER_MARK_SIZE, ProviderMark } from "../../marks/provider-mark.js";
import { ReplayPrivate, ReplayWords } from "../../session-replay-marks.js";
import { STATUS_TONE } from "../../status-tone.js";
import { useChanged } from "../../use-changed.js";
import { CARD_CORNER, CARD_LOOK, CARD_PADDING, CARD_SHADOW, Card } from "../card/card.js";
import { arrivalProps, GLYPH_ARRIVAL } from "../glyph-slot/glyph-slot.js";
import {
  INLINE_REF_LOOK,
  INLINE_REF_NAME,
  InlineRef,
  type InlineRefName,
} from "../inline-ref/inline-ref.js";
import { INLINE_REF_FIT } from "../inline-ref/inline-ref-fit.js";
import { SpinnerRing } from "../spinner/spinner.js";
import { TEXT_ELEMENT, TEXT_TONE, TEXT_VARIANT, Text } from "../text/text.js";

export type ToastTone =
  | typeof STATUS_TONE.COMPLETE
  | typeof STATUS_TONE.DANGER
  | typeof STATUS_TONE.ATTENTION
  | typeof STATUS_TONE.WORKING;

export const TOAST_HOLD = Duration.seconds(5);

const MARK_INK = "text-foreground";

const GLYPH_INK = {
  [STATUS_TONE.COMPLETE]: "text-foreground",
  [STATUS_TONE.DANGER]: "text-tone-ink",
  [STATUS_TONE.ATTENTION]: "text-tone-ink",
  [STATUS_TONE.WORKING]: "text-muted-foreground",
} as const satisfies Record<ToastTone, string>;

const OWN_GLYPH_INK = {
  [STATUS_TONE.COMPLETE]: "text-muted-foreground",
  [STATUS_TONE.DANGER]: "text-tone-ink",
  [STATUS_TONE.ATTENTION]: "text-muted-foreground",
  [STATUS_TONE.WORKING]: "text-muted-foreground",
} as const satisfies Record<ToastTone, string>;

function leadInk(tone: ToastTone, own: boolean, mark: boolean): string {
  if (mark) return MARK_INK;

  return own ? OWN_GLYPH_INK[tone] : GLYPH_INK[tone];
}

const TOAST_ROW =
  "ui-toast-row flex items-start gap-icon-gap px-list-inset py-row-inset has-[.ui-button:not(.ui-toast-dismiss_.ui-button)]:pr-toast-gap";

function ToastFrame({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <Card
      className="ui-toast-card"
      look={CARD_LOOK.RAISED}
      corner={CARD_CORNER.DIALOG}
      shadow={CARD_SHADOW.TOAST}
      padding={CARD_PADDING.NONE}
    >
      {children}
    </Card>
  );
}

const TOAST_GLYPH =
  "ui-toast-glyph mt-toast-glyph-inset flex size-control-icon flex-none [&_svg]:size-full";

const TOAST_TEXT =
  "ui-toast-text flex min-w-0 flex-1 flex-col gap-toast-line-gap py-toast-text-inset";

function ToneGlyph({ tone }: { tone: ToastTone }): React.JSX.Element {
  switch (tone) {
    case STATUS_TONE.COMPLETE:
      return <StepDoneIcon />;
    case STATUS_TONE.DANGER:
    case STATUS_TONE.ATTENTION:
      return <AlertIcon />;
    case STATUS_TONE.WORKING:
      return <SpinnerRing />;
  }
}

export interface ToastChip {
  readonly glyph: ReactNode;
  readonly label: string;
  readonly kind?: string | undefined;
  readonly name?: InlineRefName | undefined;
}

function wordsClass(named: boolean): string {
  return `ui-toast-words text-section wrap-anywhere ${named ? "line-clamp-3" : "line-clamp-2"}`;
}

const SWIPE_AWAY: ("left" | "right")[] = ["right", "left"];

interface ToastBodyProps {
  readonly tone: ToastTone;
  readonly glyph?: (() => React.JSX.Element) | undefined;
  readonly mark?: MarkProvider | undefined;
  readonly words: string;
  readonly replayMasked?: boolean | undefined;
  readonly chip?: ToastChip | undefined;
  readonly afterChip?: string | undefined;
  readonly detail?: string | undefined;
  readonly actions: ReactNode;
}

const ToastBody = memo(function ToastBody({
  tone,
  glyph,
  mark,
  words,
  replayMasked,
  chip,
  afterChip,
  detail,
  actions,
}: ToastBodyProps): React.JSX.Element {
  const Lead = glyph;
  const changed = useChanged(tone);

  return (
    <ToastFrame>
      <BaseToast.Content className={TOAST_ROW}>
        <span
          className={`${TOAST_GLYPH} ${leadInk(tone, glyph !== undefined, mark !== undefined)}`}
          {...arrivalProps(
            changed && tone === STATUS_TONE.COMPLETE ? GLYPH_ARRIVAL.CHECK : undefined,
          )}
          aria-hidden="true"
        >
          {mark !== undefined ? (
            <ProviderMark provider={mark} size={PROVIDER_MARK_SIZE.SLOT} />
          ) : Lead !== undefined ? (
            <Lead />
          ) : (
            <ToneGlyph tone={tone} />
          )}
        </span>
        <span className={TOAST_TEXT}>
          <BaseToast.Title render={<span className={wordsClass(chip !== undefined)} />}>
            <Text variant={TEXT_VARIANT.SECTION} as={TEXT_ELEMENT.SPAN}>
              <ReplayWords masked={replayMasked}>{words}</ReplayWords>
              {chip === undefined ? null : (
                <>
                  {" "}
                  <ReplayPrivate>
                    <InlineRef
                      look={INLINE_REF_LOOK.PILL}
                      fit={INLINE_REF_FIT.FLOW}
                      name={chip.name ?? INLINE_REF_NAME.NAME}
                      glyph={chip.glyph}
                      label={chip.label}
                      kind={chip.kind}
                      hint={false}
                    />
                  </ReplayPrivate>
                </>
              )}
              {afterChip === undefined ? null : ` ${afterChip}`}
            </Text>
          </BaseToast.Title>
          {detail === undefined ? null : (
            <BaseToast.Description
              render={<span className="ui-toast-detail line-clamp-2 wrap-anywhere" />}
            >
              <Text variant={TEXT_VARIANT.CAPTION} as={TEXT_ELEMENT.SPAN} tone={TEXT_TONE.MUTED}>
                <ReplayWords masked={replayMasked}>{detail}</ReplayWords>
              </Text>
            </BaseToast.Description>
          )}
        </span>
        {actions}
      </BaseToast.Content>
    </ToastFrame>
  );
});

export function Toast({
  toast,
  ...body
}: ToastBodyProps & { readonly toast: ToastObject<object> }): React.JSX.Element {
  return (
    <BaseToast.Root
      toast={toast}
      swipeDirection={SWIPE_AWAY}
      className="ui-toast"
      data-tone={body.tone}
    >
      <ToastBody {...body} />
    </BaseToast.Root>
  );
}
