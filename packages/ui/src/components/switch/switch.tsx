import { ShadcnSwitch, type ShadcnSwitchProps } from "../../shadcn/switch.js";
import { Tooltip } from "../tooltip/hint.js";

type SwitchProps = {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  describedBy?: string | undefined;
  locked?: string | undefined;
} & Omit<
  ShadcnSwitchProps,
  | "checked"
  | "defaultChecked"
  | "onChange"
  | "label"
  | "description"
  | "placement"
  | "className"
  | "style"
  | "children"
  | "readOnly"
  | "aria-checked"
  | "aria-label"
  | "aria-describedby"
>;

export function Switch({
  checked,
  onChange,
  label,
  describedBy,
  locked,
  ...input
}: SwitchProps): React.JSX.Element {
  if (locked !== undefined) {
    return (
      <Tooltip label={locked}>
        <ShadcnSwitch
          {...input}
          className="flex-none"
          checked={checked}
          readOnly
          aria-label={label}
          aria-describedby={describedBy}
        />
      </Tooltip>
    );
  }

  return (
    <ShadcnSwitch
      {...input}
      className="flex-none"
      checked={checked}
      aria-label={label}
      aria-describedby={describedBy}
      onChange={(event) => onChange(event.currentTarget.checked)}
    />
  );
}

export function SwitchMark({ checked }: { checked: boolean }): React.JSX.Element {
  return (
    <span className="ui-sw flex-none" aria-hidden="true">
      <span className="ui-sw__control">
        <span className="ui-sw__track" data-checked={checked || undefined}>
          <span className="ui-sw__thumb" />
        </span>
      </span>
    </span>
  );
}

export function SwitchRoom(): React.JSX.Element {
  return (
    <span className="ui-switch-room invisible inline-flex" aria-hidden="true">
      <SwitchMark checked={false} />
    </span>
  );
}
