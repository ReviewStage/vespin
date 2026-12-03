import { useId } from "react";
import { type MarkProvider, PROVIDER_MARK_SIZE, ProviderMark } from "../../marks/provider-mark.js";
import { BUTTON_VARIANT, type BusyProps, Button } from "../button/button.js";
import { useSettled } from "../spinner/settle-wait.js";
import { SpinnerRing } from "../spinner/spinner.js";

export interface ProviderButtonCancel {
  readonly label: string;
  readonly onPress: () => void;
}

const GATE =
  "ui-provider-button m-0 flex h-provider-gate cursor-press items-center justify-center gap-icon-gap rounded-control border-0 bg-muted px-ui-16 py-0 font-ui text-label-inline font-label text-foreground shadow-provider-gate disabled:cursor-default aria-busy:cursor-progress transition-[background-color,opacity] duration-(--ui-duration-hover) ease-motion-exit pointer-coarse:h-provider-gate-touch in-data-[ui-profile=desktop]:[-webkit-app-region:no-drag] hover:not-disabled:not-aria-busy:bg-fill-strong [&:disabled:not([aria-busy=true])]:opacity-disabled " +
  "data-[primary=true]:bg-primary data-[primary=true]:text-primary-foreground data-[primary=true]:shadow-none data-[primary=true]:hover:not-disabled:not-aria-busy:bg-ink " +
  "data-[cancelable=true]:px-ui-64";

const LAST_USED_PILL =
  "ui-provider-button-last-used pointer-events-none absolute -top-ui-8 -right-ui-6 rounded-ui-full border border-transparent bg-provider-last-used px-ui-6 py-0 text-tag leading-caption font-tag whitespace-nowrap text-provider-last-used-ink transition-opacity duration-(--ui-duration-hover) ease-motion-exit [.ui-provider-button:disabled:not([aria-busy=true])+&]:opacity-disabled";

const CANCEL =
  "ui-provider-button-cancel absolute inset-y-0 end-ui-4 flex items-center in-data-[ui-profile=desktop]:[-webkit-app-region:no-drag] data-[primary=true]:[&_.ui-button]:text-primary-foreground";

const LAST_USED = "Last used";

function GateButton({
  provider,
  words,
  primary,
  busy,
  busyLabel,
  disabled,
  cancelable,
  describedBy,
  onPress,
}: {
  provider: MarkProvider;
  words: string;
  primary: boolean;
  busy: boolean;
  busyLabel: string | undefined;
  disabled: boolean;
  cancelable: boolean;
  describedBy: string | undefined;
  onPress: () => void;
}): React.JSX.Element {
  const ringShown = useSettled(busy);

  return (
    <button
      type="button"
      className={GATE}
      data-primary={primary ? "true" : undefined}
      data-cancelable={cancelable ? "true" : undefined}
      disabled={disabled && !busy}
      aria-disabled={busy ? true : undefined}
      aria-busy={busy ? true : undefined}
      aria-describedby={describedBy}
      onClick={busy ? undefined : onPress}
    >
      {ringShown ? (
        <span className="ui-provider-button-wait size-ui-16 flex-[0_0_auto]">
          <SpinnerRing />
        </span>
      ) : (
        <ProviderMark provider={provider} size={PROVIDER_MARK_SIZE.ICON} />
      )}
      {busy ? busyLabel : words}
    </button>
  );
}

export function ProviderButton({
  provider,
  name,
  primary = false,
  busy = false,
  busyLabel,
  disabled = false,
  lastUsed = false,
  words: said,
  cancel,
  onPress,
}: BusyProps & {
  provider: MarkProvider;
  name: string;
  primary?: boolean;
  disabled?: boolean;
  lastUsed?: boolean;
  words?: string | undefined;
  cancel?: ProviderButtonCancel | undefined;
  onPress: () => void;
}): React.JSX.Element {
  const badge = useId();
  const cancelable = busy && cancel !== undefined;
  const words = said ?? `Continue with ${name}`;
  const describedBy = lastUsed ? badge : undefined;

  return (
    <span className="ui-provider-button-slot relative flex flex-col">
      <GateButton
        provider={provider}
        words={words}
        primary={primary}
        busy={busy}
        busyLabel={busyLabel}
        disabled={disabled}
        cancelable={cancelable}
        describedBy={describedBy}
        onPress={onPress}
      />
      {cancelable && cancel !== undefined ? (
        <span className={CANCEL} data-primary={primary ? "true" : undefined}>
          <Button variant={BUTTON_VARIANT.QUIET} onClick={cancel.onPress}>
            {cancel.label}
          </Button>
        </span>
      ) : null}
      {lastUsed ? (
        <span id={badge} className={LAST_USED_PILL}>
          {LAST_USED}
        </span>
      ) : null}
    </span>
  );
}
