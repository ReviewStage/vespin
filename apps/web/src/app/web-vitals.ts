import { metrics } from "@sentry/browser";
import { type Metric, onCLS, onFCP, onINP, onLCP, onTTFB } from "web-vitals";

const WEB_VITAL_METRIC = {
  LCP: "web_vital.lcp",
  INP: "web_vital.inp",
  CLS: "web_vital.cls",
  FCP: "web_vital.fcp",
  TTFB: "web_vital.ttfb",
} as const satisfies Record<Metric["name"], string>;

export function reportWebVitals(landingRoute: string): void {
  const report = ({ name, value }: Metric): void => {
    metrics.distribution(WEB_VITAL_METRIC[name], value, {
      ...(name === "CLS" ? undefined : { unit: "millisecond" }),
      attributes: { landing_route: landingRoute },
    });
  };

  onLCP(report);
  onINP(report);
  onCLS(report);
  onFCP(report);
  onTTFB(report);
}
