// @vitest-environment jsdom

import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { SettingsSection } from "../settings-section/settings-section.js";
import {
  PERMISSION_STANDING,
  PermissionMark,
  PermissionRow,
  type PermissionStanding,
} from "./permission-row.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

function mount(element: React.ReactElement): HTMLElement {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(element));

  return host;
}

function row(standing: PermissionStanding, onGrant: () => void): React.JSX.Element {
  return createElement(PermissionRow, {
    mark: createElement(PermissionMark, { glyph: null }),
    label: "Full Disk Access",
    purpose: "To open files in protected folders.",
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
