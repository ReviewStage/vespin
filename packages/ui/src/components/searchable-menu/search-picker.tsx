import { SearchField } from "../search-field/search-field.js";
import { type SearchPickProps, useSearchPick } from "./use-search-pick.js";

export function SearchPicker(props: SearchPickProps): React.JSX.Element {
  const { label } = props;
  const pick = useSearchPick(props);

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: focus and presses are the field's; the box only hears where they land.
    // biome-ignore lint/a11y/useKeyWithClickEvents: the field reads the keys.
    <div
      {...pick.holder}
      className="ui-search-picker relative min-w-0"
      onFocus={pick.show}
      onClick={(event) => {
        if (event.target instanceof HTMLInputElement) pick.show();
      }}
    >
      <SearchField
        label={label}
        placeholder={label}
        value={pick.query}
        combobox={pick.combobox}
        onClear={pick.clear}
        onChange={pick.search}
      />
      {pick.list}
    </div>
  );
}
