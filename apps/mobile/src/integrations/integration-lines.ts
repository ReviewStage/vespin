import { SERVER_ROW, type ServerRow } from "@repo/features/agent-servers-model";
import { INTEGRATION_STATUS_WORDS } from "@repo/features/integration-status-words";
import {
  INTEGRATION_PURPOSE,
  INTEGRATION_STATUS,
  type IntegrationProvider,
} from "@repo/features/integration-wire";
import { andList } from "@repo/features/words";
import type { ConnectionLine } from "@repo/ui-native";
import type { IntegrationStatuses } from "./use-integration-statuses.js";

type Statuses = Pick<IntegrationStatuses, "statusOf">;

export function rowLines(row: ServerRow, refusal: string | undefined): readonly ConnectionLine[] {
  const purpose = INTEGRATION_PURPOSE[row.provider];

  const standing: ConnectionLine | undefined =
    row.problem !== undefined
      ? { text: row.problem, problem: true }
      : row.note !== undefined
        ? { text: row.note }
        : row.kind === SERVER_ROW.RECONNECT
          ? { text: INTEGRATION_STATUS_WORDS[INTEGRATION_STATUS.EXPIRED], problem: true }
          : row.kind === SERVER_ROW.CONNECT && purpose !== undefined
            ? { text: purpose }
            : undefined;

  return [
    ...(standing === undefined ? [] : [standing]),
    ...(row.said === undefined ? [] : [{ text: row.said }]),
    ...(refusal === undefined ? [] : [{ text: refusal, problem: true }]),
  ];
}

export function heldRows(rows: readonly ServerRow[], statuses: Statuses): readonly ServerRow[] {
  return rows.filter((row) => {
    const status = statuses.statusOf(row.connection);

    return status === INTEGRATION_STATUS.CONNECTED || status === INTEGRATION_STATUS.EXPIRED;
  });
}

export interface AppWords {
  readonly lines: readonly ConnectionLine[];
  readonly warning: string | undefined;
}

export function appWords(
  provider: IntegrationProvider,
  rows: readonly ServerRow[],
  statuses: Statuses,
  refusals: ReadonlyMap<string, string>,
): AppWords {
  const names = heldRows(rows, statuses).flatMap((row) => row.accountName ?? []);
  const purpose = INTEGRATION_PURPOSE[provider];

  const standing = rows.flatMap((row) => {
    const line = row.kind === SERVER_ROW.CONNECT ? undefined : rowLines(row, undefined)[0];

    if (line === undefined) return [];
    const owner = rows.length > 1 ? row.accountName : undefined;

    return [owner === undefined ? line : { ...line, text: `${owner}: ${line.text}` }];
  });

  const said = standing.find((line) => line.problem !== true)?.text ?? purpose;

  const warnings = [
    ...standing.flatMap((line) => (line.problem === true ? [line.text] : [])),
    ...rows.flatMap((row) => refusals.get(row.connection) ?? []),
  ];

  return {
    lines: [
      ...(names.length === 0 ? [] : [{ text: andList(names) }]),
      ...(said === undefined ? [] : [{ text: said }]),
    ],
    warning: warnings.length === 0 ? undefined : warnings.join(" "),
  };
}
