import {
  type FilterGroup,
  FilterMenu,
  FilterMenuButton,
  type FilterValue,
  useMenu,
} from "@repo/ui";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const GROUPS: readonly FilterGroup[] = [
  {
    id: "priority",
    label: "Priority",
    options: ["Urgent", "High", "Medium", "Low"].map((label) => ({ id: label, label })),
  },
  {
    id: "creator",
    label: "Creator",
    chipPrefix: "Creator: ",
    options: ["Ada", "Grace", "Katherine"].map((label) => ({ id: label, label })),
  },
];

function FilterMenus(): React.JSX.Element {
  const menu = useMenu(true);
  const [value, setValue] = useState<FilterValue>({ priority: ["High"], creator: ["Ada"] });

  return (
    <>
      <CatalogSection id="filter-menu" title="Filter menu">
        <FilterMenu groups={GROUPS} value={value} onChange={setValue} />
      </CatalogSection>
      <CatalogSection id="filter-menu-button" title="Under its button">
        <div className="catalog-popover-stage">
          <FilterMenuButton menu={menu} groups={() => GROUPS} value={value} onChange={setValue} />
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
