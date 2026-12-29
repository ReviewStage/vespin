import { MAC_PROCESS_KIND, type MacProcess, type MacProcessKind } from "./contract/index.js";

const PROCESS_FIGURES = /^\s*(\d+)\s+(\d+)\s+([\d.]+)\s+(\d+)\s/u;

const KIBIBYTE = 1024;

export interface ProcessTableRow {
  readonly pid: number;
  readonly parent: number;
  readonly cpu: number;
  readonly memory: number;
  readonly command: string;
}

export interface ElectronProcessName {
  readonly kind: MacProcessKind;
  readonly name: string;
}

export function readProcessTable(text: string): ProcessTableRow[] {
  const rows: ProcessTableRow[] = [];

  for (const line of text.split("\n")) {
    const read = PROCESS_FIGURES.exec(line);

    if (read === null) continue;
    const [figures, pid, parent, cpu, memory] = read;
    const command = line.slice(figures.length).trim();

    if (command === "") continue;
    rows.push({
      pid: Number(pid),
      parent: Number(parent),
      cpu: Number(cpu),
      memory: Number(memory) * KIBIBYTE,
      command,
    });
  }

  return rows;
}

function executableName(command: string): string {
  return command.slice(command.lastIndexOf("/") + 1) || command;
}

export function appProcesses(input: {
  readonly table: readonly ProcessTableRow[];
  readonly main: number;
  readonly host: number | undefined;
  readonly electron: ReadonlyMap<number, ElectronProcessName>;
  readonly commands: ReadonlySet<number>;
}): MacProcess[] {
  const { table, main, host, electron, commands } = input;
  const byPid = new Map(table.map((row) => [row.pid, row]));
  const children = new Map<number, ProcessTableRow[]>();

  for (const row of table) {
    const siblings = children.get(row.parent);

    if (siblings === undefined) children.set(row.parent, [row]);
    else siblings.push(row);
  }

  const answered: MacProcess[] = [];
  const seen = new Set<number>();

  const walk = (row: ProcessTableRow, parent: number | undefined, kind: MacProcessKind) => {
    if (seen.has(row.pid)) return;
    seen.add(row.pid);
    const named = electron.get(row.pid);
    answered.push({
      pid: row.pid,
      ...(parent !== undefined && { parent }),
      ppid: row.parent,
      kind,
      name: named?.name ?? executableName(row.command),
      command: row.command,
      cpu: row.cpu,
      memory: row.memory,
    });

    for (const child of children.get(row.pid) ?? []) {
      const helper = electron.get(child.pid);

      if (helper !== undefined) walk(child, undefined, helper.kind);
      else if (commands.has(child.pid)) walk(child, undefined, MAC_PROCESS_KIND.COMMAND);
      else {
        walk(
          child,
          row.pid,
          kind === MAC_PROCESS_KIND.COMMAND ? MAC_PROCESS_KIND.COMMAND : MAC_PROCESS_KIND.CHILD,
        );
      }
    }
  };

  const mainRow = byPid.get(main);

  if (mainRow !== undefined) walk(mainRow, undefined, MAC_PROCESS_KIND.MAIN);
  const hostRow = host === undefined ? undefined : byPid.get(host);

  if (hostRow !== undefined) walk(hostRow, undefined, MAC_PROCESS_KIND.HOST);

  return answered;
}
