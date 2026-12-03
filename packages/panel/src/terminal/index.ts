import type { TerminalModule } from "./contract.js";
import "./index.css";
import { createTerminal } from "./terminal-surface.js";

export const terminal: TerminalModule = { create: createTerminal };
