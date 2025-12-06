import path from "path";
import dotenv from "dotenv";

dotenv.config();

export const config = {
  port: parseInt(process.env.PORT || "3000", 10),
  jwtSecret: process.env.JWT_SECRET || "dev-secret",
  dbPath: process.env.DB_PATH || path.join(process.cwd(), "data", "app.db"),
  importCron: process.env.IMPORT_CRON || "0 2 * * *",
  importDir: path.isAbsolute(process.env.IMPORT_DIR || "")
    ? (process.env.IMPORT_DIR as string)
    : path.join(process.cwd(), process.env.IMPORT_DIR || "data/imports")
};
