import { Context } from "effect";

export const HOST_VM_FALLBACK = {
  FOLDER: "folder",
  REFUSE: "refuse",
} as const;

type HostVmFallback = (typeof HOST_VM_FALLBACK)[keyof typeof HOST_VM_FALLBACK];

const DEVICE_WITHOUT_VMS: HostVmFallback = HOST_VM_FALLBACK.FOLDER;

export const DeviceWithoutVms = Context.Reference<HostVmFallback>(
  "@repo/service/DeviceWithoutVms",
  { defaultValue: () => DEVICE_WITHOUT_VMS },
);
