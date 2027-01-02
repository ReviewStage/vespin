import { ROW_SEARCH } from "@repo/features/search-score";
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
  SETTINGS_ROW_REACH,
  SearchableMenu,
  SelectTrigger,
  SettingsRow,
  type SettingsRowDensity,
  type SettingsRowIndent,
  Tooltip,
  usePhoneSettingsRows,
} from "@repo/ui";
import type { ShownError } from "@repo/ui/reported-failure";
import { ReplayWords } from "@repo/ui/session-replay-marks";
import { useDisclosure } from "@repo/ui/use-disclosure";
import { useEffect, useId, useRef, useState } from "react";
import { replayMaskedError } from "./marks.js";

export const FIELD_WIDTH: Readonly<Record<ChipWidth, string>> = {
  [CHIP_WIDTH.AUTO]: "w-auto max-w-full",
  [CHIP_WIDTH.FIELD]: "w-chip-field max-w-full",
  [CHIP_WIDTH.WIDE_FIELD]: "w-chip-field-wide max-w-full",
  [CHIP_WIDTH.MIN_FIELD]: "w-auto min-w-chip-min-field max-w-full",
  [CHIP_WIDTH.FIXED]: "w-chip-field-half max-w-full",
  [CHIP_WIDTH.FILL]: "w-full",
};

export function useFieldWidth(width: ChipWidth): string {
  return FIELD_WIDTH[usePhoneSettingsRows() ? CHIP_WIDTH.AUTO : width];
}

interface PickerProps {
  label: string;
  describedBy?: string | undefined;
  invalid?: true | undefined;
  value: string | undefined;
  checked?: ReadonlySet<string> | undefined;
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
  lead?: React.ReactNode;
  anchor?: string | undefined;
  disabled?: boolean | undefined;
  locked?: string | undefined;
  align?: PopoverAlign | undefined;
  width?: ChipWidth | undefined;
  look?: typeof CHIP_LOOK.FIELD | typeof CHIP_LOOK.TOOLBAR | undefined;
  chevron?: boolean | undefined;
  menuWidth?: PopoverWidth | undefined;
  onOpen?: (() => void) | undefined;
  onSearch?: ((query: string) => void) | undefined;
  onQuery?: ((query: string) => void) | undefined;
  openRequest?: number | undefined;
  onPick: (id: string) => void;
}

export function Picker({
  label,
  describedBy,
  invalid,
  value,
  checked,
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
  lead,
  anchor,
  disabled,
  locked,
  align = POPOVER_ALIGN.END,
  width = CHIP_WIDTH.FIELD,
  look = CHIP_LOOK.FIELD,
  chevron = look === CHIP_LOOK.FIELD,
  menuWidth = POPOVER_WIDTH.NARROW,
  onOpen,
  onSearch,
  onQuery,
  openRequest,
  onPick,
}: PickerProps): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const phone = usePhoneSettingsRows();
  const fieldWidth = useFieldWidth(width);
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

  const words = <ReplayWords masked={valueReplayMasked}>{valueLabel}</ReplayWords>;

  const button = {
    ref: chip,
    ...(anchor ? searchAnchorProps(anchor) : undefined),
    "aria-label": `${label}: ${valueLabel}`,
    "aria-describedby": describedBy,
    "aria-invalid": invalid,
    "aria-haspopup": "dialog",
    "aria-expanded": open,
    "aria-controls": open ? menuId : undefined,
    disabled,
    "aria-disabled": locked === undefined ? undefined : true,
    onClick: () => {
      if (locked !== undefined) return;

      if (!open) onOpen?.();
      setOpen(!open);
    },
  } as const;

  return (
    <span
      className={`settings-picker ${phone ? "" : "relative "}inline-flex min-w-0 items-center ${width === CHIP_WIDTH.FILL ? "w-full" : "flex-initial"}`}
      ref={row}
    >
      <Tooltip label={open ? undefined : (locked ?? (iconOnly ? valueLabel : undefined))}>
        {look === CHIP_LOOK.FIELD && !iconOnly ? (
          <SelectTrigger {...button} className={fieldWidth} icon={valueIcon}>
            {words}
          </SelectTrigger>
        ) : (
          <Chip
            {...button}
            look={look}
            width={width}
            iconOnly={iconOnly && valueIcon != null}
            chevron={chevron}
          >
            {valueIcon}
            <ChipName>{words}</ChipName>
          </Chip>
        )}
      </Tooltip>
      {drawn.mounted ? (
        <SearchableMenu
          search={ROW_SEARCH}
          leaving={drawn.leaving}
          ref={drawn.ref}
          id={menuId}
          label={label}
          placeholder={placeholder}
          value={value}
          checked={checked}
          checkboxes={checked !== undefined}
          note={note}
          lead={lead}
          noMatch={noMatch}
          align={align}
          width={menuWidth}
          replayUnmasked={replayUnmasked}
          onSearch={onSearch}
          onQuery={onQuery}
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
                    if (checked === undefined) close();
                    press();
                  },
                };
          })}
          onPick={(id) => {
            if (checked === undefined) close();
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
  action,
  ...picker
}: Omit<PickerProps, "describedBy" | "invalid"> & {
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
      label={picker.label}
      adornment={<SavedTick saves={saves} />}
      description={detail}
      error={replayMaskedError(error)}
      reach={SETTINGS_ROW_REACH.VALUE}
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
