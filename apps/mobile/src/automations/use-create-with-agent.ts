import { chiefAskedForAutomation } from "@repo/features/automation-agent-brief";
import { iosAgentRoute } from "@repo/features/ios-app-links";
import { useRouter } from "expo-router";
import { layDraft } from "../agents/composer-drafts.js";
import { useChiefStartsWork } from "../screens/app-sidebar.js";
import { showPickedPage } from "../split-columns.js";
import { useOnTab } from "../tab-route.js";
import { CREATE_WITH_AGENT_ROUTE } from "./automation-routes.js";

export function useCreateWithAgent(): (() => void) | undefined {
  const router = useRouter();
  const onTab = useOnTab();
  const { on, chief } = useChiefStartsWork();

  if (!on) return () => router.push(CREATE_WITH_AGENT_ROUTE);

  if (chief === undefined) return undefined;

  return () => {
    layDraft(chief.id, chiefAskedForAutomation);
    router.push(onTab(iosAgentRoute(chief.id)));
    showPickedPage();
  };
}
