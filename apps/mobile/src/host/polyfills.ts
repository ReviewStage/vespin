import "./polyfills-core.js";
import "./polyfills-fetch.js";
import "@formatjs/intl-datetimeformat/polyfill.js";
import "@formatjs/intl-datetimeformat/locale-data/en.js";
import "@formatjs/intl-datetimeformat/add-all-tz.js";
import type { DateTimeFormatConstructor as FormatJsDateTimeFormat } from "@formatjs/intl-datetimeformat";
import { getCalendars } from "expo-localization";

const deviceZone = getCalendars()[0]?.timeZone;

if (deviceZone && "polyfilled" in Intl.DateTimeFormat) {
  try {
    // SAFETY: a polyfilled `Intl.DateTimeFormat` is FormatJS's, which adds `__setDefaultTimeZone`.
    (Intl.DateTimeFormat as FormatJsDateTimeFormat).__setDefaultTimeZone(deviceZone);
  } catch {}
}
