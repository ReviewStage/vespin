import { ENTITY_KIND } from "@repo/features/entity-kind";
import {
  ActivityIcon,
  Building2Icon,
  CircleDollarSignIcon,
  GaugeIcon,
  LayoutDashboardIcon,
  ReceiptIcon,
  ScrollTextIcon,
  UsersIcon,
  WrenchIcon,
} from "@repo/ui/icons";
import { EntityGlyph } from "../../entities/entity-glyph.js";
import { ADMIN_SECTION_WORDS, ADMIN_TAB, type AdminTab } from "../routing.js";

export interface AdminPlace {
  tab: AdminTab;
  label: string;
  icon: React.ReactNode;
}

const GLYPH_BY_TAB = {
  [ADMIN_TAB.DASHBOARD]: <LayoutDashboardIcon />,
  [ADMIN_TAB.COST]: <CircleDollarSignIcon />,
  [ADMIN_TAB.BILLING]: <ReceiptIcon />,
  [ADMIN_TAB.RELIABILITY]: <ActivityIcon />,
  [ADMIN_TAB.AGENTS]: <EntityGlyph kind={ENTITY_KIND.AGENT} />,
  [ADMIN_TAB.TOOLS]: <WrenchIcon />,
  [ADMIN_TAB.PROMPTS]: <ScrollTextIcon />,
  [ADMIN_TAB.WORKSPACES]: <Building2Icon />,
  [ADMIN_TAB.USERS]: <UsersIcon />,
  [ADMIN_TAB.LIMITS]: <GaugeIcon />,
} satisfies { readonly [Tab in AdminTab]: React.ReactNode };

export const ADMIN_PLACES: readonly AdminPlace[] = Object.values(ADMIN_TAB).map((tab) => ({
  tab,
  label: ADMIN_SECTION_WORDS[tab],
  icon: GLYPH_BY_TAB[tab],
}));

export function adminPlace(tab: AdminTab): AdminPlace {
  return { tab, label: ADMIN_SECTION_WORDS[tab], icon: GLYPH_BY_TAB[tab] };
}
