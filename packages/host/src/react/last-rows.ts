import { useState } from "react";

export function useLastRows<Row>(
  owner: string | undefined,
  rows: readonly Row[] | undefined,
): readonly Row[] | undefined {
  const [last, keep] = useState({ owner, rows });

  if (rows !== undefined && rows !== last.rows) keep({ owner, rows });

  return last.owner === owner ? last.rows : undefined;
}
