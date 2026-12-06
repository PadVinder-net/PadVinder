// Same start as main.ts: Sentry first, then the rest, so `pg` is instrumented.
import {
  flushMonitoring,
  readMonitoringSettings,
  startServerMonitoring,
  type MonitoringSettings,
} from "@padvinder/monitoring";

let settings: MonitoringSettings;
try {
  settings = readMonitoringSettings(process.env);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
startServerMonitoring({ service: "worker", settings });

const { runBackupCommand } = await import("./backup/backup-command");
process.exitCode = await runBackupCommand(process.argv.slice(2), process.env, {
  out: (line) => console.log(line),
  err: (line) => console.error(line),
});
await flushMonitoring();
