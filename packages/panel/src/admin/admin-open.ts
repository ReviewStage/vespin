import { SURFACE_KIND } from "@repo/features/surface-open";
import type { UseQueryResult } from "@tanstack/react-query";
import { createContext, useContext } from "react";
import { FIRST_DRAW } from "../surface-open-span.js";
import { useSurfaceOpenSpan } from "../use-surface-open-span.js";

interface AdminOpen {
  readonly subject: string;
  readonly shown: boolean;
}

const AdminOpenContext = createContext<AdminOpen | undefined>(undefined);

export const AdminOpenProvider = AdminOpenContext.Provider;

export function useAdminOpenSpan(
  read: Pick<UseQueryResult, "data" | "isError" | "isFetching">,
): void {
  const open = useContext(AdminOpenContext);

  const first = read.isFetching ? FIRST_DRAW.KEPT : FIRST_DRAW.LIVE;

  useSurfaceOpenSpan({
    kind: SURFACE_KIND.ADMIN,
    subject: open?.subject,
    shown: open?.shown === true,
    first: read.data === undefined ? undefined : first,
    failed: read.isError,
    rows: 1,
  });
}
