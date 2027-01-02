import {
  PRODUCT_SURFACE_EVENT,
  type ProductEventPropertiesFor,
  productLoadCount,
  type RecordSurfaceEvent,
} from "@repo/features/analytics";
import { Option, Schema } from "effect";
import { Settings } from "react-native";

const SEEN_KEY = "notificationServiceCountsSeen";

const totalSchema = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));

const countsSchema = Schema.fromJsonString(
  Schema.Struct({ received: totalSchema, expired: totalSchema }),
);

type Counts = typeof countsSchema.Type;

type ServiceRun = ProductEventPropertiesFor<typeof PRODUCT_SURFACE_EVENT.PUSH_SERVICE_RUN>;

export interface NotificationServiceCrumb {
  readonly category: "push_service";
  readonly level: "warning";
  readonly message: string;
  readonly data: Pick<ServiceRun, "pushes_received" | "pushes_expired">;
}

interface NotificationServiceWatch {
  readonly onActive: (listener: (active: boolean) => void) => () => void;
  readonly sharing: boolean;
  readonly read: () => string | undefined;
  readonly count: RecordSurfaceEvent;
  readonly keepCrumb: (crumb: NotificationServiceCrumb) => void;
  readonly build: Pick<ServiceRun, "app_build"> | undefined;
}

const NONE_SEEN: Counts = { received: 0, expired: 0 };

const decodeCounts = Schema.decodeUnknownOption(countsSchema);

function takeUnseen(json: string | undefined): Counts | undefined {
  const totals = Option.getOrUndefined(decodeCounts(json));

  if (totals === undefined) return undefined;
  const seen = Option.getOrElse(decodeCounts(Settings.get(SEEN_KEY)), () => NONE_SEEN);

  if (totals.received === seen.received && totals.expired === seen.expired) return undefined;
  Settings.set({ [SEEN_KEY]: Schema.encodeSync(countsSchema)(totals) });
  const startedOver = totals.received < seen.received || totals.expired < seen.expired;

  return startedOver
    ? totals
    : { received: totals.received - seen.received, expired: totals.expired - seen.expired };
}

export function forgetUnseenPushes(read: () => string | undefined): void {
  takeUnseen(read());
}

export function watchNotificationService({
  onActive,
  sharing,
  read,
  count,
  keepCrumb,
  build,
}: NotificationServiceWatch): () => void {
  const take = () => {
    const unseen = takeUnseen(read());

    if (unseen === undefined || !sharing) return;

    const counts = {
      pushes_received: productLoadCount(unseen.received),
      pushes_expired: productLoadCount(unseen.expired),
    };

    count(PRODUCT_SURFACE_EVENT.PUSH_SERVICE_RUN, { ...counts, ...build });

    if (unseen.expired === 0) return;
    keepCrumb({
      category: "push_service",
      level: "warning",
      message: "iOS ended the notification service's time",
      data: counts,
    });
  };

  const stop = onActive((active) => {
    if (active) take();
  });

  return () => {
    stop();

    if (!sharing) take();
  };
}
