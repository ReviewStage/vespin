import type { ReactNode } from "react";
import { ReplayPrivate } from "../../session-replay-marks.js";
import { VisuallyHidden } from "../visually-hidden/visually-hidden.js";

export interface PortTableColumn {
  readonly key: string;
  readonly icon: ReactNode;
  readonly label: string;
}

export function PortTable({
  label,
  portLabel,
  columns,
  empty,
  children,
}: {
  label: string;
  portLabel: string;
  columns: readonly PortTableColumn[];
  empty?: string | undefined;
  children?: ReactNode;
}): React.JSX.Element {
  if (empty !== undefined) {
    return <p className="ui-port-table-note">{empty}</p>;
  }

  return (
    <table className="ui-port-table" aria-label={label}>
      <thead>
        <tr>
          <th scope="col" className="ui-port-table-head">
            <VisuallyHidden>{portLabel}</VisuallyHidden>
          </th>
          {columns.map((column) => (
            <th key={column.key} scope="col" className="ui-port-table-head">
              <span className="ui-port-table-head-icon" aria-hidden="true">
                {column.icon}
              </span>
              {column.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  );
}

export function PortTableRow({
  port,
  detail,
  children,
}: {
  port: number;
  detail?: string | undefined;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <tr className="ui-port-table-row">
      <th scope="row" className="ui-port-table-port">
        <span className="ui-port-table-number">{port}</span>

        {detail === undefined ? null : (
          <ReplayPrivate>
            <span className="ui-port-table-detail">{detail}</span>
          </ReplayPrivate>
        )}
      </th>
      {children}
    </tr>
  );
}

export function PortTableCell({
  stop,
  children,
}: {
  stop?: ReactNode;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <td className="ui-port-table-cell">
      <span className="ui-port-table-act">
        {children}
        <span className="ui-port-table-stop">{stop}</span>
      </span>
    </td>
  );
}
