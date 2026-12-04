import { useLocalSearchParams } from "expo-router";
import { START_PURPOSE } from "../../../automations/automation-routes.js";
import { NewTaskScreen } from "../../../screens/start-screens.js";
import { draftPictures } from "../../../share/draft-pictures.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

export default function StartTaskRoute() {
  const { parent, section, prompt, workspace, repository, pictures, purpose } =
    useLocalSearchParams<{
      purpose?: string;
      parent?: string;
      section?: string;
      prompt?: string;
      workspace?: string;
      repository?: string;
      pictures?: string;
    }>();

  return (
    <NewTaskScreen
      parent={parent === "" ? undefined : parent}
      section={section === "" ? undefined : section}
      repository={prompt === undefined && repository !== "" ? repository : undefined}
      forAutomation={purpose === START_PURPOSE.AUTOMATION}
      draft={
        prompt === undefined
          ? undefined
          : { prompt, workspaceId: workspace, repository, pictures: draftPictures(pictures) }
      }
    />
  );
}
