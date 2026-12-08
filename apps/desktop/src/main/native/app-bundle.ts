import { execFileSync } from "node:child_process";
import path from "node:path";
import { app } from "electron";

const NOTIFICATION_SETTINGS =
  "x-apple.systempreferences:com.apple.Notifications-Settings.extension";

export function appBundlePath(): string {
  return path.resolve(app.getPath("exe"), "..", "..", "..");
}

let bundleIdRead: string | undefined;

export function appBundleId(): string | undefined {
  if (bundleIdRead !== undefined) return bundleIdRead || undefined;

  try {
    bundleIdRead = execFileSync(
      "/usr/bin/plutil",
      [
        "-extract",
        "CFBundleIdentifier",
        "raw",
        "-o",
        "-",
        path.join(appBundlePath(), "Contents", "Info.plist"),
      ],
      { encoding: "utf8" },
    ).trim();
  } catch {
    bundleIdRead = "";
  }

  return bundleIdRead || undefined;
}

export function appNotificationSettings(): string {
  const id = appBundleId();

  return id === undefined
    ? NOTIFICATION_SETTINGS
    : `${NOTIFICATION_SETTINGS}?id=${encodeURIComponent(id)}`;
}
