import type { MarkTarget } from "@repo/ui/daybreak";
import { contextBridge, ipcRenderer } from "electron";
import { INTRODUCTION, type IntroductionBridge } from "../introduction";

window.addEventListener("error", () => window.close(), true);

contextBridge.exposeInMainWorld("introduction", {
  start: (play) => {
    ipcRenderer.once(INTRODUCTION.TARGET, (_event, target: MarkTarget) => play(target));
  },
  fade: (opacity) => ipcRenderer.send(INTRODUCTION.FADE, opacity),
} satisfies IntroductionBridge);
