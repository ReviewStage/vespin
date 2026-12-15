import { vercelOrphanSweepApp } from "@repo/service/maintenance/vercel-orphan-sweep-app";
import { routeFromHttpRouter } from "../../route-effect.js";

export default routeFromHttpRouter(vercelOrphanSweepApp());
