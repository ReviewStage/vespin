import { orphanedSnapshotSweepApp } from "@repo/service/maintenance/orphaned-snapshot-sweep-app";
import { routeFromHttpRouter } from "../../route-effect.js";

export default routeFromHttpRouter(orphanedSnapshotSweepApp());
