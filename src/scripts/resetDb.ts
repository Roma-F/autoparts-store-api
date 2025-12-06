import fs from "fs";
import { config } from "../config";
import { initDb } from "../db";

if (fs.existsSync(config.dbPath)) {
  fs.unlinkSync(config.dbPath);
  console.log(`Removed ${config.dbPath}`);
}

initDb();
console.log("Database recreated with seed data");
