import { type FilterGroup, FilterMenu, useMenu } from "@repo/ui";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

interface Field extends Omit<FilterGroup, "options"> {
  readonly options: readonly string[];
}

const PRIORITY: Field = {
  id: "priority",
  label: "Priority",
  options: ["Urgent", "High", "Medium", "Low"],
};

const PEOPLE: Field = {
  id: "creator",
  label: "Creator",
  chipPrefix: "Creator: ",
  options: ["Ada", "Grace", "Katherine"],
};

function Filtering({
  fields,
  first = [],
}: {
  fields: readonly Field[];
  first?: readonly string[];
}): React.JSX.Element {
  const menu = useMenu(true);
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set(first));

  const toggle = (option: string) =>
    setPicked((was) => {
      const next = new Set(was);

      if (!next.delete(option)) next.add(option);

      return next;
    });

  const groups = (): readonly FilterGroup[] =>
    fields.map((field) => ({
      ...field,
      options: field.options.map((option) => ({
        id: option,
        label: option,
        checked: picked.has(option),
        onToggle: () => toggle(option),
      })),
    }));

  return (
    <FilterMenu
      label="Filter"
      placeholder="Search filters"
      noMatch="No filters match"
      menu={menu}
      count={picked.size}
      groups={groups}
      onClear={() => setPicked(new Set())}
    />
  );
}

function FilterMenus(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="filter-menu-groups" title="Groups that fold">
        <div className="catalog-popover-stage">
          <Filtering fields={[PRIORITY, PEOPLE]} first={["High", "Ada"]} />
        </div>
      </CatalogSection>
      <CatalogSection id="filter-menu-lone" title="One group">
        <div className="catalog-popover-stage">
          <Filtering fields={[PEOPLE]} />
        </div>
      </CatalogSection>
    </>
  );
}

export const FILTER_MENU_EXAMPLE: Example = {
  id: "filter-menu",
  title: "Filter menu",
  Render: FilterMenus,
};
