import { createServerFn } from "@tanstack/react-start";

/** The structured Atlas boundary log for this server, reasons only. */
export const atlasBoundaryLogFn = createServerFn({ method: "GET" }).handler(async () => {
  const { atlasBoundaryLog } = await import("./diagnostics.server");
  return atlasBoundaryLog();
});

/** Whether the committed RPC signature snapshot matches the migrations. */
export const rpcSnapshotStatusFn = createServerFn({ method: "GET" }).handler(async () => {
  const { rpcSnapshotStatus } = await import("./diagnostics.server");
  return rpcSnapshotStatus();
});
