import express from "express";
import cors from "cors";
import morgan from "morgan";
import cron from "node-cron";
import { config } from "./config";
import { initDb } from "./db";
import { router } from "./routes";
import { processImportDir } from "./importCron";

initDb();

const app = express();
app.use(cors());
app.use(express.json({ limit: "2mb" }));
app.use(morgan("dev"));
app.use(router);

cron.schedule(config.importCron, () => {
  const count = processImportDir();
  console.log(`[cron] scanned import dir, processed ${count} files at ${new Date().toISOString()}`);
});

app.listen(config.port, () => {
  console.log(`API server listening on port ${config.port}`);
});
