import {
  PRODUCT_EVENT,
  productLaunchSeconds,
  type RecordProductEvent,
} from "@repo/features/analytics";
import {
  AUTH_EVENT,
  AUTH_RENEWAL_OUTCOME,
  AUTH_RETRY_OUTCOME,
  FORCED_SIGN_OUT_REASON,
  type WatchAuth,
} from "@repo/features/auth-watch";
import { defineMetric, METRIC_KIND, METRIC_UNIT, type SyncTelemetrySink } from "@repo/sync";

const RENEWAL = defineMetric({
  kind: METRIC_KIND.DISTRIBUTION,
  name: "auth.renewal",
  unit: METRIC_UNIT.MILLISECOND,
  attributes: { outcome: Object.values(AUTH_RENEWAL_OUTCOME) },
});

const RETRY = defineMetric({
  kind: METRIC_KIND.COUNTER,
  name: "auth.retry",
  attributes: { outcome: Object.values(AUTH_RETRY_OUTCOME) },
});

const FORCED_SIGN_OUT = defineMetric({
  kind: METRIC_KIND.COUNTER,
  name: "auth.forced_sign_out",
  attributes: { reason: Object.values(FORCED_SIGN_OUT_REASON) },
});

export function authTelemetry(
  telemetry: SyncTelemetrySink,
  recordProductEvent: RecordProductEvent,
): WatchAuth {
  return (event) => {
    switch (event.kind) {
      case AUTH_EVENT.RENEWAL: {
        const { outcome, elapsedMs } = event;

        telemetry.distribution(RENEWAL, elapsedMs, { outcome });
        recordProductEvent(PRODUCT_EVENT.ACCOUNT_RENEWAL, {
          renewal_outcome: outcome,
          renewal_seconds: productLaunchSeconds(elapsedMs),
        });

        return;
      }

      case AUTH_EVENT.RETRY: {
        const { outcome } = event;

        telemetry.count(RETRY, 1, { outcome });
        recordProductEvent(PRODUCT_EVENT.ACCOUNT_RETRY, { retry_outcome: outcome });

        return;
      }

      case AUTH_EVENT.FORCED_SIGN_OUT: {
        const { reason } = event;

        telemetry.count(FORCED_SIGN_OUT, 1, { reason });
        recordProductEvent(PRODUCT_EVENT.ACCOUNT_FORCED_SIGN_OUT, {
          forced_sign_out_reason: reason,
        });
      }
    }
  };
}
