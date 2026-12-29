import { getCalendars } from "expo-localization";

export function deviceZone(): string | undefined {
  return getCalendars()[0]?.timeZone ?? undefined;
}
