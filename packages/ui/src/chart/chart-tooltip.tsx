import { MenuCardFrame } from "../components/card/card.js";

export function ChartTooltipRow({
  indicator,
  name,
  value,
}: {
  indicator: React.ReactNode;
  name: React.ReactNode;
  value: React.ReactNode;
}) {
  return (
    <div className="ui-chart-tooltip-row">
      {indicator}
      <div className="ui-chart-tooltip-entry">
        <span className="ui-chart-tooltip-name">{name}</span>
        {value}
      </div>
    </div>
  );
}

export function ChartTooltipSwatch({ color }: { color: string | undefined }) {
  return <div className="ui-chart-tooltip-swatch" style={{ backgroundColor: color }} />;
}

export function ChartTooltipCard({ children }: { children: React.ReactNode }) {
  return <MenuCardFrame className="ui-chart-tooltip grid px-2 py-1.5">{children}</MenuCardFrame>;
}

export function ChartTooltipFrame({
  label,
  rows,
}: {
  label: React.ReactNode;
  rows: readonly {
    readonly key: string;
    readonly color: string;
    readonly name: React.ReactNode;
    readonly value: React.ReactNode;
  }[];
}) {
  return (
    <ChartTooltipCard>
      <div className="ui-chart-tooltip-label">{label}</div>
      {rows.map((row) => (
        <ChartTooltipRow
          key={row.key}
          indicator={<ChartTooltipSwatch color={row.color} />}
          name={row.name}
          value={<span className="ui-chart-tooltip-value">{row.value}</span>}
        />
      ))}
    </ChartTooltipCard>
  );
}
