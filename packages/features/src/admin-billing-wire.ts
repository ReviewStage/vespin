import type { AdminBillingFigures } from "./admin-answer-wire.js";

export interface AdminBillingWorkspace extends AdminBillingFigures {
  id: string;
  name: string;
  personal: boolean;
  wouldRefuse: boolean;
}

export interface AdminBilling {
  generatedAt: number;
  month: string;
  currentMonth: string;
  months: string[];
  includedUsd: number;
  totals: {
    usageUsd: number;
    billableUsd: number;
    workspacesOver: number;
  };
  workspaces: AdminBillingWorkspace[];
}
