import { type ReactNode, useEffect, useState } from "react";
import { IconButton } from "../button/button.js";
import {
  DISCLOSURE_BODY,
  DISCLOSURE_TURN,
  DisclosureBody,
  DisclosureChevron,
  DisclosureScope,
  useDisclosureFold,
} from "../disclosure/disclosure.js";
import {
  SettingsRow,
  SettingsRowActSlot,
  type SettingsRowControl,
  type SettingsRowControls,
  type SettingsRowIndent,
} from "./settings-row.js";
import { SettingsRowFoldPress } from "./settings-row-press.js";

export function SettingsFoldRow({
  label,
  adornment,
  description,
  leading,
  indent,
  foldLabel,
  defaultOpen = false,
  actions,
  controls,
  control,
  children,
}: {
  label: ReactNode;
  adornment?: ReactNode;
  description?: ReactNode;
  leading?: ReactNode;
  indent?: SettingsRowIndent | undefined;
  foldLabel: string;
  defaultOpen?: boolean | undefined;
  actions?: ((control: SettingsRowControl) => ReactNode) | undefined;
  controls?: SettingsRowControls | undefined;
  control?: ((control: SettingsRowControl) => ReactNode) | undefined;
  children: ReactNode;
}): React.JSX.Element {
  const { state } = useDisclosureFold(defaultOpen);

  return (
    <DisclosureScope state={state}>
      <SettingsRowFoldPress value={state.toggle}>
        <SettingsRow
          label={label}
          adornment={adornment}
          description={description}
          controls={controls}
          leading={leading}
          indent={indent}
          below={
            state.open
              ? () => (
                  <div className="ui-settings-row-fold min-w-0">
                    <DisclosureBody inset={DISCLOSURE_BODY.NONE}>{children}</DisclosureBody>
                  </div>
                )
              : undefined
          }
          end={(ids) => (
            <>
              <IconButton
                icon={<DisclosureChevron turn={DISCLOSURE_TURN.DOWN} />}
                label={foldLabel}
                aria-expanded={state.open}
                onClick={state.toggle}
              />
              {actions?.(ids)}
            </>
          )}
        >
          {control}
        </SettingsRow>
      </SettingsRowFoldPress>
    </DisclosureScope>
  );
}

const revealRows = new WeakMap<HTMLElement, () => void>();

export function revealSettingsRow(row: HTMLElement): void {
  const fold = row.closest<HTMLElement>(".ui-settings-rows-fold[hidden]");

  if (fold !== null) revealRows.get(fold)?.();
}

export function SettingsRowsFold({
  label,
  head,
  rows,
  room = true,
  opened,
  open: held,
  onOpenChange,
}: {
  label: string;
  head: (chevron: ReactNode) => ReactNode;
  rows?: ReactNode;
  room?: boolean | undefined;
  opened?: number | undefined;
  open?: boolean | undefined;
  onOpenChange?: ((open: boolean) => void) | undefined;
}): React.JSX.Element {
  const [kept, setKept] = useState(false);
  const open = held ?? kept;

  const setOpen = (next: boolean) => {
    setKept(next);
    onOpenChange?.(next);
  };

  const { state } = useDisclosureFold(false, { open, onOpenChange: setOpen });
  const folds = rows !== undefined && rows !== null && rows !== false;
  useEffect(() => {
    if (opened !== undefined) setKept(true);
  }, [opened]);

  return (
    <DisclosureScope state={state}>
      <SettingsRowFoldPress value={folds ? state.toggle : undefined}>
        {head(
          folds ? (
            <IconButton
              icon={<DisclosureChevron turn={DISCLOSURE_TURN.DOWN} />}
              label={label}
              aria-expanded={state.open}
              onClick={state.toggle}
            />
          ) : room ? (
            <SettingsRowActSlot />
          ) : null,
        )}
      </SettingsRowFoldPress>
      {folds ? (
        <div
          className="ui-settings-rows-fold"
          hidden={!state.open}
          ref={(element) => {
            if (element !== null) revealRows.set(element, () => setOpen(true));
          }}
        >
          <div className="ui-disclosure-body">{rows}</div>
        </div>
      ) : null}
    </DisclosureScope>
  );
}
