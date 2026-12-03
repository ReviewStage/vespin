import { ComputerUseHelper, computerUseHelperProcess } from "@repo/host/effect";
import { Layer } from "effect";
import { nativeHelperPath } from "./native-helper";

const COMPUTER_USE_BINARY = "mac-computer-use";

export function computerUseHelperLayer() {
  return Layer.effect(
    ComputerUseHelper,
    computerUseHelperProcess(nativeHelperPath(COMPUTER_USE_BINARY)),
  );
}
