const CAMERA_UNAVAILABLE = "No camera is available on this device.";
const CAMERA_DENIED = "Allow Camera access in Settings to take a photo or video.";

export async function cameraRefusal(
  available: () => Promise<boolean>,
  askPermission: () => Promise<{ readonly granted: boolean }>,
): Promise<string | undefined> {
  if (!(await available())) return CAMERA_UNAVAILABLE;

  return (await askPermission()).granted ? undefined : CAMERA_DENIED;
}
