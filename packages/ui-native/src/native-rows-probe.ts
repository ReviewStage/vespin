// native-rows-probe.ts -- whether this launch draws the native rows probe (`-nativeRows true`): a task row as one native view and a held message under UIKit's own menu, for STAG-6494's A/B on one build. A proof, never merged.

import { requireOptionalNativeModule } from "expo";

/** The app's interactions module, as far as the probe reads it: the launch's flag, which a build without it never has. */
interface ProbeModule {
  readonly nativeRowsProbe?: boolean;
}

/** Whether the launch asked for the probe; read once, since a launch argument never changes while the app runs. */
export const NATIVE_ROWS_PROBE: boolean =
  requireOptionalNativeModule<ProbeModule>("NativeInteractions")?.nativeRowsProbe === true;
