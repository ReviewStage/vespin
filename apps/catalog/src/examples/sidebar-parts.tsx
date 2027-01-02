import { PRODUCT_NAME } from "@repo/features/product-name";
import {
  AVATAR_SIZE,
  Avatar,
  ComposeIcon,
  GearIcon,
  IconButton,
  NAV_CURRENT,
  NavItem,
  PROGRESS_TONE,
  ProductMark,
  SearchIcon,
  SidebarAccountRow,
  SidebarFoot,
  SidebarIdentity,
  SidebarMeters,
  SidebarPlaces,
  SidebarRule,
} from "@repo/ui";
import type { Example } from "../example";
import { CatalogSection } from "../section";

function SidebarParts(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="sidebar-identity" title="Head">
        <div className="catalog-narrow">
          <SidebarIdentity name={PRODUCT_NAME} mark={<ProductMark fill small />} />
        </div>
      </CatalogSection>
      <CatalogSection id="sidebar-identity-qualified" title="Head on a surface of its own">
        <div className="catalog-narrow">
          <SidebarIdentity
            name={PRODUCT_NAME}
            qualifier="Admin"
            mark={<ProductMark fill small />}
          />
        </div>
      </CatalogSection>
      <CatalogSection id="sidebar-places" title="Places over their rule">
        <div className="catalog-narrow">
          <SidebarPlaces label="Places">
            <NavItem icon={<ComposeIcon />}>New task</NavItem>
            <NavItem icon={<SearchIcon />} current={NAV_CURRENT.PAGE}>
              Search
            </NavItem>
          </SidebarPlaces>
          <SidebarRule />
        </div>
      </CatalogSection>
      <CatalogSection id="sidebar-foot" title="Foot">
        <div className="catalog-narrow">
          <SidebarFoot>
            <SidebarMeters
              label="Usage"
              expanded={false}
              onClick={() => undefined}
              lines={[
                {
                  key: "plan",
                  mark: <ProductMark fill small />,
                  meters: [
                    {
                      key: "5h",
                      percent: 38,
                      tone: PROGRESS_TONE.WORKING,
                      words: "38%",
                      unit: "5h",
                    },
                    {
                      key: "wk",
                      percent: 100,
                      tone: PROGRESS_TONE.ATTENTION,
                      words: "100%",
                      unit: "wk",
                    },
                  ],
                },
              ]}
            />
            <SidebarAccountRow>
              <NavItem icon={<Avatar name="Ada Lovelace" size={AVATAR_SIZE.ACCOUNT} decorative />}>
                Ada Lovelace
              </NavItem>
              <IconButton icon={<GearIcon />} label="Settings" />
            </SidebarAccountRow>
          </SidebarFoot>
        </div>
      </CatalogSection>
    </>
  );
}

export const SIDEBAR_PARTS_EXAMPLE: Example = {
  id: "sidebar-parts",
  title: "Sidebar parts",
  Render: SidebarParts,
};
