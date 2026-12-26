import { useState } from "react";
import type { FieldControl } from "../form-field/form-field.js";
import { type SearchPickProps, useSearchPick } from "../searchable-menu/use-search-pick.js";
import { ChipsField, type FieldChip } from "./chips-field.js";

export function PickChipsField({
  chips,
  onRemove,
  field,
  disabled,
  ...props
}: SearchPickProps & {
  chips: readonly FieldChip[];
  onRemove: (id: string) => void;
  field?: FieldControl | undefined;
  disabled?: boolean | undefined;
}): React.JSX.Element {
  const [said, setSaid] = useState("");

  const pick = useSearchPick({
    ...props,
    onPick: (id) => {
      props.onPick(id);
      setSaid(`${props.rows.find((row) => row.id === id)?.label ?? ""} added`);
    },
  });

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: focus and presses are the field's; the box only hears where they land.
    <div
      {...pick.holder}
      className="ui-pick-chips-field relative min-w-0"
      onBlur={(event) => {
        pick.holder.onBlur(event);

        if (!event.currentTarget.contains(event.relatedTarget)) pick.clear();
      }}
    >
      <ChipsField
        chips={chips}
        typed={pick.query}
        onTyped={pick.search}
        onKey={pick.combobox.onKeyDown}
        onRemove={(id) => {
          onRemove(id);
          setSaid(`${chips.find((chip) => chip.id === id)?.words ?? ""} removed`);
        }}
        onPress={pick.show}
        said={said}
        field={field}
        label={props.label}
        placeholder={props.label}
        disabled={disabled}
        input={pick.combobox.field}
      />
      {pick.list}
    </div>
  );
}
