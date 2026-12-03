import { useLocalSearchParams } from "expo-router";
import { MoveTaskScreen } from "../../../screens/move-screens.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

export default function MoveTaskRoute() {
  const { task = "" } = useLocalSearchParams<{ task: string }>();

  return <MoveTaskScreen taskId={task} />;
}
