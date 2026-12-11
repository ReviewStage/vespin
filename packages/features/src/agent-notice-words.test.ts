import { describe, expect, it } from "vitest";
import { folderFallbackWords } from "./agent-notice-words.js";
import { DEVICE_VMS_UNAVAILABLE } from "./device-agent-wire.js";

describe("folderFallbackWords", () => {
  it("names the Mac to its owner alone, and the agent's machine to a teammate", () => {
    const noKvm = {
      ownerId: "owner",
      name: "Studio",
      vmsUnavailable: DEVICE_VMS_UNAVAILABLE.NO_KVM,
    };

    const unreported = { ownerId: "owner", name: "Studio", vmsUnavailable: null };

    expect([
      folderFallbackWords(noKvm, "owner"),
      folderFallbackWords(noKvm, "teammate"),
      folderFallbackWords(unreported, "owner"),
      folderFallbackWords(unreported, "teammate"),
    ]).toEqual([
      "VMs unavailable on Studio: it has no hypervisor. Running in a folder there.",
      "VMs unavailable on the agent's machine: it has no hypervisor. Running in a folder there.",
      "Studio hasn't reported VMs. Running in a folder there.",
      "The agent's machine hasn't reported VMs. Running in a folder there.",
    ]);
  });
});
