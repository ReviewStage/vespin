import { describe, expect, it } from "vitest";
import { folderFallbackWords } from "./agent-notice-words.js";
import { DEVICE_VMS_UNAVAILABLE } from "./device-agent-wire.js";

describe("folderFallbackWords", () => {
  it("names the Mac only when handed its name, and the agent's machine otherwise", () => {
    const noKvm = { vmsUnavailable: DEVICE_VMS_UNAVAILABLE.NO_KVM };
    const unreported = { vmsUnavailable: null };

    expect([
      folderFallbackWords(noKvm, "Studio"),
      folderFallbackWords(noKvm),
      folderFallbackWords(unreported, "Studio"),
      folderFallbackWords(unreported),
    ]).toEqual([
      "VMs unavailable on Studio: it has no hypervisor. Running in a folder there.",
      "VMs unavailable on the agent's machine: it has no hypervisor. Running in a folder there.",
      "Studio hasn't reported VMs. Running in a folder there.",
      "The agent's machine hasn't reported VMs. Running in a folder there.",
    ]);
  });
});
