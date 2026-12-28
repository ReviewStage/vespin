import {
  BUTTON_VARIANT,
  Button,
  SettingsActionRow,
  SettingsRow,
  TEXT_TONE,
  usePhoneSettingsRows,
} from "@repo/ui";

export function LeaveActRow({
  label,
  description,
  press,
  pressLabel,
  busy,
  busyLabel,
  disabled = false,
  onPress,
}: {
  label: React.ReactNode;
  description?: React.ReactNode;
  press: string;
  pressLabel?: string | undefined;
  busy: boolean;
  busyLabel: string;
  disabled?: boolean | undefined;
  onPress: () => void;
}): React.JSX.Element {
  if (usePhoneSettingsRows()) {
    return (
      <SettingsActionRow
        label={label}
        description={description}
        tone={TEXT_TONE.DANGER}
        busy={busy}
        busyLabel={busyLabel}
        disabled={disabled}
        onPress={onPress}
      />
    );
  }

  return (
    <SettingsRow label={label} description={description}>
      {(ids) => (
        <Button
          variant={BUTTON_VARIANT.DANGER_OUTLINE}
          label={pressLabel}
          aria-describedby={ids["aria-describedby"]}
          busy={busy}
          busyLabel={busyLabel}
          disabled={disabled}
          onClick={onPress}
        >
          {press}
        </Button>
      )}
    </SettingsRow>
  );
}
