import { gitCredentialApp } from "@repo/service/agents/sandbox-git-credential-app";
import { routeFromHttpRouter } from "../../route-effect.js";

export default routeFromHttpRouter(gitCredentialApp());
