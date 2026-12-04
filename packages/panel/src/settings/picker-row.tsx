import { searchAnchorProps } from "@repo/settings/settings-anchors";
import {
  CHIP_LOOK,
  CHIP_WIDTH,
  Chip,
  ChipName,
  type ChipWidth,
  type FootRow,
  type MenuRow,
  POPOVER_ALIGN,
  POPOVER_WIDTH,
  type PopoverAlign,
  type PopoverWidth,
  SavedTick,
  SearchableMenu,
  SettingsRow,
  type SettingsRowDensity,
  type SettingsRowIndent,
  Tooltip,
} from "@repo/ui";
import type { ShownError } from "@repo/ui/reported-failure";
import { ReplayWords } from "@repo/ui/session-replay-marks";
import { useDisclosure } from "@repo/ui/use-disclosure";
import { useEffect, useId, useRef, useState } from "react";
import { replayMaskedError } from "./marks.js";

interface PickerProps {
  label: string;
  describedBy?: string | undefined;
  invalid?: true | undefined;
  value: string | undefined;
  valueLabel: string;
  valueReplayMasked?: boolean | undefined;
  valueIcon?: React.ReactNode;
  iconOnly?: boolean | undefined;
  replayUnmasked?: boolean | undefined;
  rows: readonly MenuRow[];
  foot?: readonly FootRow[] | undefined;
  placeholder?: string | undefined;
  noMatch: string;
  note?: React.ReactNode;
  anchor?: string | undefined;
  disabled?: boolean | undefined;
  locked?: string | undefined;
  hint?: string | undefined;
  card?: React.ReactNode;
  align?: PopoverAlign | undefined;
  width?: ChipWidth | undefined;
  look?: typeof CHIP_LOOK.FIELD | typeof CHIP_LOOK.TOOLBAR | undefined;
  chevron?: boolean | undefined;
  menuWidth?: PopoverWidth | undefined;
  onOpen?: (() => void) | undefined;
  onSearch?: ((query: string) => void) | undefined;
  openRequest?: number | undefined;
  onPick: (id: string) => void;
}

export function Picker({
  label,
  describedBy,
  invalid,
  value,
  valueLabel,
  valueReplayMasked = false,
  valueIcon,
  iconOnly = false,
  replayUnmasked,
  rows,
  foot,
  placeholder,
  noMatch,
  note,
  anchor,
  disabled,
  locked,
  hint,
  card,
  align = POPOVER_ALIGN.END,
  width = CHIP_WIDTH.FIELD,
  look = CHIP_LOOK.FIELD,
  chevron = look === CHIP_LOOK.FIELD,
  menuWidth = POPOVER_WIDTH.NARROW,
  onOpen,
  onSearch,
  openRequest,
  onPick,
}: PickerProps): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const drawn = useDisclosure(open);
  const menuId = useId();
  const row = useRef<HTMLSpanElement>(null);
  const chip = useRef<HTMLButtonElement>(null);

  const close = () => {
    setOpen(false);
    chip.current?.focus();
  };

  useEffect(() => {
    if (openRequest === undefined || openRequest === 0 || disabled) return;
    onOpen?.();
    setOpen(true);
  }, [openRequest]);

  return (
    <span
      className={`settings-picker relative inline-flex min-w-0 items-center ${width === CHIP_WIDTH.FILL ? "w-full" : "flex-initial"}`}
      ref={row}
    >
      <Tooltip
        label={open ? undefined : (locked ?? hint ?? (iconOnly ? valueLabel : undefined))}
        card={open ? undefined : card}
      >
        <Chip
          ref={chip}
          look={look}
          width={width}
          iconOnly={iconOnly && valueIcon != null}
          chevron={chevron}
          {...(anchor ? searchAnchorProps(anchor) : undefined)}
          aria-label={`${label}: ${valueLabel}`}
          aria-describedby={describedBy}
          aria-invalid={invalid}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls={open ? menuId : undefined}
          disabled={disabled}
          aria-disabled={locked === undefined ? undefined : true}
          onClick={() => {
            if (locked !== undefined) return;

            if (!open) onOpen?.();
            setOpen(!open);
          }}
        >
          {valueIcon}
          <ChipName>
            <ReplayWords masked={valueReplayMasked}>{valueLabel}</ReplayWords>
          </ChipName>
        </Chip>
      </Tooltip>
      {drawn.mounted ? (
        <SearchableMenu
          leaving={drawn.leaving}
          ref={drawn.ref}
          id={menuId}
          label={label}
          placeholder={placeholder}
          value={value}
          note={note}
          noMatch={noMatch}
          align={align}
          width={menuWidth}
          replayUnmasked={replayUnmasked}
          onSearch={onSearch}
          rows={rows.map((listed) =>
            listed.actions === undefined
              ? listed
              : {
                  ...listed,
                  actions: {
                    ...listed.actions,
                    onPick: (id) => {
                      close();
                      listed.actions?.onPick(id);
                    },
                  },
                },
          )}
          foot={foot?.map((pinned) => {
            const press = pinned.onPress;

            return press === undefined
              ? pinned
              : {
                  ...pinned,
                  onPress: () => {
                    close();
                    press();
                  },
                };
          })}
          onPick={(id) => {
            close();
            onPick(id);
          }}
          onClose={close}
          onLeave={(left) => {
            if (!(left instanceof Node && row.current?.contains(left))) setOpen(false);
          }}
        />
      ) : null}
    </span>
  );
}

export function PickerRow({
  detail,
  saves = 0,
  error,
  density,
  indent,
  leading,
  labelReplayUnmasked = false,
  action,
  ...picker
}: Omit<PickerProps, "describedBy" | "invalid"> & {
  labelReplayUnmasked?: boolean | undefined;
  detail?: React.ReactNode;
  saves?: number | undefined;
  error?: ShownError | undefined;
  density?: SettingsRowDensity | undefined;
  indent?: SettingsRowIndent | undefined;
  leading?: React.ReactNode;
  action?: React.ReactNode;
}): React.JSX.Element {
  return (
    <SettingsRow
      density={density}
      indent={indent}
      leading={leading}
      label={<ReplayWords unmasked={labelReplayUnmasked}>{picker.label}</ReplayWords>}
      adornment={<SavedTick saves={saves} />}
      description={detail}
      error={replayMaskedError(error)}
    >
      {(control) => (
        <>
          <Picker
            {...picker}
            describedBy={control["aria-describedby"]}
            invalid={control["aria-invalid"]}
          />
          {action}
        </>
      )}
    </SettingsRow>
  );
}
