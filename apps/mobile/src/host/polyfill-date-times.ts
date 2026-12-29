import type { DateTimeFormatConstructor as FormatJsDateTimeFormat } from "@formatjs/intl-datetimeformat";
import { intlInstalledOnRead } from "./polyfills-intl.js";

export function dateTimesInstalledOnRead(zoneOf: () => string | undefined): void {
  intlInstalledOnRead("DateTimeFormat", () => {
    require("@formatjs/intl-datetimeformat/polyfill.js");
    require("@formatjs/intl-datetimeformat/locale-data/en.js");
    require("@formatjs/intl-datetimeformat/add-all-tz.js");
    const zone = zoneOf();

    if (zone === undefined || !("polyfilled" in Intl.DateTimeFormat)) return;

    try {
      // SAFETY: a polyfilled `Intl.DateTimeFormat` is FormatJS's, which adds `__setDefaultTimeZone`.
      (Intl.DateTimeFormat as FormatJsDateTimeFormat).__setDefaultTimeZone(zone);
    } catch {}
  });
}
