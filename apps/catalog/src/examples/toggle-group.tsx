import {
  GAP,
  Stack,
  TOGGLE_GROUP_SIZE,
  TOGGLE_GROUP_TYPE,
  TOGGLE_GROUP_VARIANT,
  ToggleGroup,
  type ToggleGroupItem,
  type ToggleGroupSize,
  type ToggleGroupVariant,
} from "@repo/ui";
import { BoldIcon, CodeIcon, ItalicIcon } from "@repo/ui/icons";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const LEVELS: readonly ToggleGroupItem[] = [
  { value: "debug", label: "Debug" },
  { value: "info", label: "Info" },
  { value: "warning", label: "Warning" },
  { value: "error", label: "Error" },
  { value: "fatal", label: "Fatal", disabled: true },
];

const MARKS: readonly ToggleGroupItem[] = [
  { value: "bold", icon: <BoldIcon />, ariaLabel: "Bold" },
  { value: "italic", icon: <ItalicIcon />, ariaLabel: "Italic" },
  { value: "code", icon: <CodeIcon />, ariaLabel: "Code" },
];

const EFFORTS: readonly ToggleGroupItem[] = [
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
  { value: "xhigh", label: "Extra high", badge: "Recommended" },
];

const LONG: readonly ToggleGroupItem[] = [
  {
    value: "cron",
    label: "Move packages/service/src/maintenance/maintenance-sweep.ts under the cron's own folder",
  },
  { value: "keep", label: "Leave it where it is" },
];

function Many({
  label,
  items,
  start,
  size,
  variant,
  disabled,
}: {
  label: string;
  items: readonly ToggleGroupItem[];
  start: readonly string[];
  size?: ToggleGroupSize;
  variant?: ToggleGroupVariant;
  disabled?: boolean;
}): React.JSX.Element {
  const [value, setValue] = useState(start);

  return (
    <div>
      <ToggleGroup
        aria-label={label}
        items={items}
        value={value}
        size={size}
        variant={variant}
        disabled={disabled}
        onChange={setValue}
      />
    </div>
  );
}

function One({
  label,
  items,
  start,
  readOnly,
}: {
  label: string;
  items: readonly ToggleGroupItem[];
  start: string | undefined;
  readOnly?: boolean;
}): React.JSX.Element {
  const [value, setValue] = useState(start);

  return (
    <div>
      <ToggleGroup
        type={TOGGLE_GROUP_TYPE.SINGLE}
        aria-label={label}
        items={items}
        value={value}
        variant={TOGGLE_GROUP_VARIANT.BUTTONS}
        readOnly={readOnly}
        onChange={setValue}
      />
    </div>
  );
}

function ToggleGroups(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="toggle-group-tray" title="Tray">
        <Stack gap={GAP.SECTION}>
          {Object.values(TOGGLE_GROUP_SIZE).map((size) => (
            <Many
              key={size}
              label={`Levels ${size}`}
              items={LEVELS}
              start={["warning", "error"]}
              size={size}
            />
          ))}
          <Many label="Marks" items={MARKS} start={["bold"]} />
          <Many label="Levels, off" items={LEVELS} start={["info"]} disabled />
        </Stack>
      </CatalogSection>
      <CatalogSection id="toggle-group-buttons" title="Buttons">
        <Stack gap={GAP.SECTION}>
          {Object.values(TOGGLE_GROUP_SIZE).map((size) => (
            <Many
              key={size}
              label={`Levels ${size}`}
              items={LEVELS}
              start={["warning", "error"]}
              size={size}
              variant={TOGGLE_GROUP_VARIANT.BUTTONS}
            />
          ))}
          <One label="Effort" items={EFFORTS} start="high" />
          <One label="Sweep" items={LONG} start="cron" />
          <One label="Effort, answered" items={EFFORTS} start="xhigh" readOnly />
        </Stack>
      </CatalogSection>
    </>
  );
}

export const TOGGLE_GROUP_EXAMPLE: Example = {
  id: "toggle-group",
  title: "Toggle groups",
  Render: ToggleGroups,
};
