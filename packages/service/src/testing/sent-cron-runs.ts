import { Schema } from "effect";
import { sentMetrics } from "./sent-metrics.js";
import { type RecordingSentry, sentOfType } from "./sentry-transport.js";

const CheckInSchema = Schema.Struct({
  check_in_id: Schema.String,
  monitor_slug: Schema.String,
  status: Schema.String,
  monitor_config: Schema.Struct({
    schedule: Schema.Struct({ type: Schema.String, value: Schema.String }),
  }),
});

const decodeCheckIn = Schema.decodeUnknownSync(Schema.fromJsonString(CheckInSchema));

function sentCheckIns({ sent }: RecordingSentry) {
  return sentOfType(sent, "check_in").map(({ text }) => decodeCheckIn(text));
}

export function sentCronRun(sentry: RecordingSentry) {
  const checkIns = sentCheckIns(sentry);

  return {
    checkInIds: new Set(checkIns.map((checkIn) => checkIn.check_in_id)).size,
    checkIns: checkIns.map((checkIn) => [
      checkIn.monitor_slug,
      checkIn.status,
      checkIn.monitor_config.schedule.value,
    ]),
    durations: sentMetrics(sentry).flatMap(({ name, value, unit, attributes }) =>
      name === "app.cron.duration_ms"
        ? [
            {
              timed: value >= 0,
              unit,
              slug: attributes.slug?.value,
              status: attributes.status?.value,
            },
          ]
        : [],
    ),
  };
}

export function cronRunOf(slug: string, crontab: string, status: "ok" | "error") {
  return {
    checkInIds: 1,
    checkIns: [
      [slug, "in_progress", crontab],
      [slug, status, crontab],
    ],
    durations: [{ timed: true, unit: "millisecond", slug, status }],
  };
}
