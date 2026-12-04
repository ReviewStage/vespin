import assert from "node:assert/strict";
import { it } from "vitest";
import { trustedSenderOf } from "./trusted-sender";

const PANEL_URL = "file:///app/renderer.html";

const trusted = trustedSenderOf([PANEL_URL]);

function eventFrom(sender: { destroyed: boolean; url: string }) {
  return {
    sender: {
      isDestroyed: () => sender.destroyed,
      getURL: () => {
        if (sender.destroyed) throw new TypeError("Object has been destroyed");

        return sender.url;
      },
    },
    senderFrame: null,
  };
}

it("trusts a live window on the app's page and no other", () => {
  assert.equal(trusted(eventFrom({ destroyed: false, url: PANEL_URL })), true);
  assert.equal(trusted(eventFrom({ destroyed: false, url: "https://example.com" })), false);
});

it("treats a destroyed window as untrusted instead of throwing", () => {
  assert.equal(trusted(eventFrom({ destroyed: true, url: PANEL_URL })), false);
});
