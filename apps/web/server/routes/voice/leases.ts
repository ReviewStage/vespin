import { voiceCallLeasesHandler } from "@repo/service/voice/voice-call-lease";
import { nativeAgents } from "../../native-agents.js";
import { routeFromWebServices } from "../../route-effect.js";

export default routeFromWebServices(voiceCallLeasesHandler, nativeAgents);
