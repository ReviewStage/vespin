import { type AuthEvent, authCrumb } from "@repo/features/auth-watch";
import { addBreadcrumb } from "@sentry/react-native";

export function keepAuthEvent(event: AuthEvent): void {
  addBreadcrumb(authCrumb(event));
}
