import path from "node:path";
import { ComputerUseHelper, computerUseHelperProcess } from "@repo/host/effect";
import { Layer } from "effect";

const COMPUTER_USE_BINARY = "mac-computer-use";

export function computerUseHelperLayer(nativeDirectory: string) {
  return Layer.effect(
    ComputerUseHelper,
    computerUseHelperProcess(path.join(nativeDirectory, COMPUTER_USE_BINARY)),
  );
}
