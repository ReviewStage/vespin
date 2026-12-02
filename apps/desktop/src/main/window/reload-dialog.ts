import { PRODUCT_NAME } from "@repo/features/product-name";
import type { BrowserWindow, MessageBoxOptions } from "electron";
import { MAXIMUM_REVIVALS_PER_LOAD } from "./renderer-revival";

const RELOAD_ANSWER = 0;

const RELOAD_OR_QUIT: MessageBoxOptions = {
  type: "error",
  message: `${PRODUCT_NAME}'s window stopped working`,
  detail: `It reloaded ${MAXIMUM_REVIVALS_PER_LOAD} times and still couldn't load.`,
  buttons: ["Reload", `Quit ${PRODUCT_NAME}`],
  defaultId: RELOAD_ANSWER,
  cancelId: RELOAD_ANSWER,
};

export interface ReloadQuestionDoors {
  readonly app: Pick<Electron.App, "focus">;
  readonly dialog: Pick<Electron.Dialog, "showMessageBox">;
}

export async function askReloadPanel(
  window: BrowserWindow,
  doors: ReloadQuestionDoors,
): Promise<boolean> {
  if (process.platform === "darwin") doors.app.focus({ steal: true });
  window.show();
  const { response } = await doors.dialog.showMessageBox(window, RELOAD_OR_QUIT);

  return response === RELOAD_ANSWER;
}
