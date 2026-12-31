import "./src/host/polyfills-core.js";
import "./src/host/polyfills-fetch.js";
import "./src/host/keyboard-watch.js";
import { ExtensionTextRamp } from "@repo/ui-native/share-sheet";
import { createElement } from "react";
import { Appearance, AppRegistry } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { shareExtensionModule } from "./src/share/share-extension-module.js";
import { ShareExtensionPage } from "./src/share/share-extension-page.js";

Appearance.setColorScheme(shareExtensionModule.colorScheme());

function ShareExtensionRoot() {
  return createElement(
    ExtensionTextRamp,
    null,
    createElement(SafeAreaProvider, null, createElement(ShareExtensionPage)),
  );
}

AppRegistry.registerComponent("ShareExtension", () => ShareExtensionRoot);
