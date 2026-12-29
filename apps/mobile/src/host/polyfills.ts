import "./polyfills-core.js";
import "./polyfills-fetch.js";
import { deviceZone } from "./device-zone.js";
import { dateTimesInstalledOnRead } from "./polyfill-date-times.js";

dateTimesInstalledOnRead(deviceZone);
