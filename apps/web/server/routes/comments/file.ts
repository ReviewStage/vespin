import { resolveHostedUserId } from "@repo/service/auth/bearer";
import { commentFilesApp } from "@repo/service/tasks/comment-files-app";
import { routeFromHttpRouter } from "../../route-effect.js";

export default routeFromHttpRouter(commentFilesApp({ resolveUserId: resolveHostedUserId }));
