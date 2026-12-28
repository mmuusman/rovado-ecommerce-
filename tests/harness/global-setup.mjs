import { startCluster, buildDatabase } from "./db.mjs";
// One cluster per run. Test files clone a template, so they stay independent and can run in parallel.
export default async function setup({ provide }) {
  const cluster = await startCluster();
  try {
    await Promise.all([buildDatabase(cluster, "tpl_before", { until: "20260923000000" }), buildDatabase(cluster, "tpl_lockdown", { until: "20261228000100" }), buildDatabase(cluster, "tpl_after")]);
  } catch (e) { await cluster.stop(); throw e; }
  provide("pgPort", cluster.port);
  return () => cluster.stop();
}
