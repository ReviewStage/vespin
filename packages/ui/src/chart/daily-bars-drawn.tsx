import { Bar, BarChart, CartesianGrid, Cell, XAxis, YAxis } from "recharts";
import { PARTIAL_DAY_OPACITY } from "../admin-format.js";
import { partialDayKey } from "../daily-series.js";
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "./chart.js";
import type { DailyBarsProps } from "./daily-bars.js";

export function DailyBarsDrawn<Day extends { readonly day: string }>({
  config,
  data,
  series,
  stack,
  axis,
  height,
  radius,
  generatedAt,
  today,
  dayText,
  valueFormatter,
  onOpenDay,
}: DailyBarsProps<Day>): React.JSX.Element {
  const partialDay = partialDayKey(data, generatedAt, today);
  const barChartProps: Pick<React.ComponentProps<typeof BarChart>, "onClick"> = {};

  if (onOpenDay) {
    barChartProps.onClick = ({ activeLabel }) => {
      const clicked = data.find((point) => point.day === activeLabel);

      if (clicked) onOpenDay(clicked.day);
    };
  }

  return (
    <ChartContainer
      config={config}
      className="ui-daily-bars"
      data-opens={onOpenDay === undefined ? undefined : ""}
      style={{ height }}
    >
      <BarChart data={[...data]} {...barChartProps}>
        <CartesianGrid vertical={false} />
        <XAxis
          dataKey="day"
          tick={{ fill: "var(--ui-color-text-muted)" }}
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          minTickGap={32}
          tickFormatter={(day: string) => dayText(day, undefined)}
        />
        <YAxis
          tick={{ fill: "var(--ui-color-text-muted)" }}
          tickLine={false}
          axisLine={false}
          {...axis}
        />
        <ChartTooltip
          content={
            <ChartTooltipContent
              labelFormatter={(value) => dayText(String(value), partialDay)}
              {...(valueFormatter === undefined ? {} : { valueFormatter })}
            />
          }
        />
        {series.map((each, index) => (
          <Bar
            key={each.key}
            dataKey={each.key}
            {...(stack === undefined ? {} : { stackId: stack })}
            fill={each.fill}
            radius={index === series.length - 1 ? radius : 0}
          >
            {data.map((point) => (
              <Cell
                key={point.day}
                fillOpacity={point.day === partialDay ? PARTIAL_DAY_OPACITY : 1}
              />
            ))}
          </Bar>
        ))}
      </BarChart>
    </ChartContainer>
  );
}
