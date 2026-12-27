import type { MenuCommand, MenuSubject } from "@repo/features/ios-menu-commands";
import { type NativeModule, requireNativeModule } from "expo";

type MenuCommandsEvents = {
  readonly onCommand: (event: { readonly command: MenuCommand; readonly index?: number }) => void;
};

declare class MenuCommandsModule extends NativeModule<MenuCommandsEvents> {
  setState(
    subject: MenuSubject,
    enabled: readonly MenuCommand[],
    toggled: readonly MenuCommand[],
    workspaces: readonly string[],
    chosenWorkspace: number,
    laterTitle: string,
    titles: Readonly<Record<string, string>>,
  ): void;
}

export const menuCommandsModule = requireNativeModule<MenuCommandsModule>("MenuCommands");
