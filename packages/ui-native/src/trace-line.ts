import { requireOptionalNativeModule } from "expo";

const traced = requireOptionalNativeModule<{ traceLine(line: string): void }>("NativeInteractions");

export function traceLine(line: string): void {
  traced?.traceLine(line);
}
