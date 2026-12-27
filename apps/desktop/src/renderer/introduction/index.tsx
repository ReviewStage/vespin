import { createRoot } from "react-dom/client";
import type { IntroductionBridge } from "../../introduction";
import { Introduction } from "./introduction";

const element = document.getElementById("root");
const current: Window & { introduction?: IntroductionBridge } = window;
const bridge = current.introduction;

if (element && bridge) {
  const root = createRoot(element);

  const finish = () => {
    root.unmount();
    window.close();
  };

  bridge.start((target) => {
    root.render(<Introduction target={target} fade={bridge.fade} finish={finish} />);
  });
} else window.close();
