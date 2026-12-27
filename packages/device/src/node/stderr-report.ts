import type { ReportAttributes } from "@repo/host/seams";

function writeLine(message: string): void {
  try {
    process.stderr.write(`${message}\n`);
  } catch {}
}

export function reportedLine(message: string, attributes?: ReportAttributes): string {
  const said = [
    attributes?.reason,
    attributes?.attempt === undefined ? undefined : `attempt ${attributes.attempt}`,
  ].filter((part) => part !== undefined);

  return said.length === 0 ? message : `${message} (${said.join(", ")})`;
}

export function reportToStderr(message: string, attributes?: ReportAttributes): void {
  writeLine(reportedLine(message, attributes));
}

export function tolerateClosedStderr(): void {
  process.stderr.on("error", () => undefined);
}
