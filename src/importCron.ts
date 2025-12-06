import fs from "fs";
import path from "path";
import { config } from "./config";
import { importFile } from "./services/importService";

const pendingDir = path.join(config.importDir, "pending");
const processedDir = path.join(config.importDir, "processed");
const failedDir = path.join(config.importDir, "failed");

function ensureDirs() {
  [config.importDir, pendingDir, processedDir, failedDir].forEach((dir) => {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  });
}

export function processImportDir() {
  ensureDirs();
  const files = fs.readdirSync(pendingDir).filter((f) => f.toLowerCase().endsWith(".xml"));
  let processed = 0;

  files.forEach((file) => {
    const fullPath = path.join(pendingDir, file);
    try {
      importFile(fullPath, `cron:${file}`);
      const target = path.join(processedDir, file);
      if (fs.existsSync(target)) fs.unlinkSync(target);
      fs.renameSync(fullPath, target);
      processed += 1;
      console.log(`[import] processed ${file}`);
    } catch (err: any) {
      const target = path.join(failedDir, file);
      if (fs.existsSync(target)) fs.unlinkSync(target);
      fs.renameSync(fullPath, target);
      console.error(`[import] failed ${file}: ${err?.message || err}`);
    }
  });

  return processed;
}
