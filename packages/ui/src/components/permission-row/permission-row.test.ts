// @vitest-environment jsdom

import { act, createElement, useState } from "react";
import { expect, test } from "vitest";
import { mount } from "../../testing/mount.js";
import { SettingsSection } from "../settings-section/settings-section.js";
import {
  PERMISSION_STANDING,
  PermissionMark,
  PermissionRow,
  type PermissionStanding,
} from "./permission-row.js";

function row(standing: PermissionStanding, onGrant: () => void): React.JSX.Element {
  return createElement(PermissionRow, {
    mark: createElement(PermissionMark, { glyph: null }),
    label: "Full Disk Access",
    standing,
    onGrant,
  });
}

function AskedOnce(): React.JSX.Element {
  const [standing, setStanding] = useState<PermissionStanding>(PERMISSION_STANDING.ASK);

  return createElement(
    SettingsSection,
    null,
    row(standing, () => setStanding(PERMISSION_STANDING.ALLOWED)),
  );
}

test("Grant… asks for a permission not yet granted, and the row then says Granted", async () => {
  const host = mount(createElement(AskedOnce));

  const grant = [...host.querySelectorAll("button")].find(
    (button) => button.textContent === "Grant…",
  );

  await act(async () => grant?.click());

  expect(host.textContent).toContain("Granted");
  expect(host.querySelector("button")).toBeNull();
});
