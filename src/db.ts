import fs from "fs";
import path from "path";
import Database from "better-sqlite3";
import { config } from "./config";
import { normalizeSku } from "./utils";

const dbDirectory = path.dirname(config.dbPath);
if (!fs.existsSync(dbDirectory)) {
  fs.mkdirSync(dbDirectory, { recursive: true });
}

export const db = new Database(config.dbPath);
db.pragma("foreign_keys = ON");

let initialized = false;

function runSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS brands(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE
    );
    CREATE TABLE IF NOT EXISTS makes(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE
    );
    CREATE TABLE IF NOT EXISTS models(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      make_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      FOREIGN KEY(make_id) REFERENCES makes(id)
    );
    CREATE TABLE IF NOT EXISTS generations(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      model_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      years_from INTEGER,
      years_to INTEGER,
      FOREIGN KEY(model_id) REFERENCES models(id)
    );
    CREATE TABLE IF NOT EXISTS modifications(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      generation_id INTEGER NOT NULL,
      engine TEXT,
      body TEXT,
      drive TEXT,
      year_from INTEGER,
      year_to INTEGER,
      vin_pattern TEXT,
      FOREIGN KEY(generation_id) REFERENCES generations(id)
    );
    CREATE TABLE IF NOT EXISTS categories(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      parent_id INTEGER,
      name TEXT NOT NULL,
      FOREIGN KEY(parent_id) REFERENCES categories(id)
    );
    CREATE TABLE IF NOT EXISTS products(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category_id INTEGER NOT NULL,
      brand_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      oem_code TEXT,
      description TEXT,
      FOREIGN KEY(category_id) REFERENCES categories(id),
      FOREIGN KEY(brand_id) REFERENCES brands(id)
    );
    CREATE TABLE IF NOT EXISTS skus(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL,
      sku TEXT NOT NULL UNIQUE,
      normalized_sku TEXT NOT NULL UNIQUE,
      barcode TEXT,
      weight REAL,
      length REAL,
      width REAL,
      height REAL,
      FOREIGN KEY(product_id) REFERENCES products(id)
    );
    CREATE TABLE IF NOT EXISTS cross_refs(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      from_sku_id INTEGER NOT NULL,
      to_sku_id INTEGER NOT NULL,
      relation_type TEXT NOT NULL,
      source TEXT,
      FOREIGN KEY(from_sku_id) REFERENCES skus(id),
      FOREIGN KEY(to_sku_id) REFERENCES skus(id)
    );
    CREATE TABLE IF NOT EXISTS fitments(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sku_id INTEGER NOT NULL,
      modification_id INTEGER NOT NULL,
      match_type TEXT NOT NULL,
      FOREIGN KEY(sku_id) REFERENCES skus(id),
      FOREIGN KEY(modification_id) REFERENCES modifications(id)
    );
    CREATE TABLE IF NOT EXISTS prices(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sku_id INTEGER NOT NULL,
      currency TEXT NOT NULL DEFAULT 'RUB',
      amount REAL NOT NULL,
      FOREIGN KEY(sku_id) REFERENCES skus(id)
    );
    CREATE TABLE IF NOT EXISTS stocks(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sku_id INTEGER NOT NULL,
      location TEXT NOT NULL,
      qty INTEGER NOT NULL,
      is_virtual INTEGER NOT NULL DEFAULT 0,
      sla_days INTEGER DEFAULT 2,
      FOREIGN KEY(sku_id) REFERENCES skus(id)
    );
    CREATE TABLE IF NOT EXISTS users(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'customer'
    );
    CREATE TABLE IF NOT EXISTS orders(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      total_amount REAL NOT NULL,
      currency TEXT NOT NULL DEFAULT 'RUB',
      delivery_option TEXT,
      address TEXT,
      FOREIGN KEY(user_id) REFERENCES users(id)
    );
    CREATE TABLE IF NOT EXISTS order_items(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL,
      sku_id INTEGER NOT NULL,
      qty INTEGER NOT NULL,
      price_amount REAL NOT NULL,
      price_currency TEXT NOT NULL DEFAULT 'RUB',
      FOREIGN KEY(order_id) REFERENCES orders(id),
      FOREIGN KEY(sku_id) REFERENCES skus(id)
    );
    CREATE TABLE IF NOT EXISTS payments(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL,
      status TEXT NOT NULL,
      provider TEXT NOT NULL,
      payload TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY(order_id) REFERENCES orders(id)
    );
    CREATE TABLE IF NOT EXISTS imports(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      source TEXT NOT NULL,
      started_at TEXT NOT NULL,
      finished_at TEXT,
      status TEXT NOT NULL,
      errors_json TEXT
    );
  `);
}

function ensureSeed() {
  const brandCount = db.prepare("SELECT COUNT(1) as count FROM brands").get().count as number;
  if (brandCount > 0) return;

  const now = new Date().toISOString();
  const insert = {
    brand: db.prepare("INSERT INTO brands(name) VALUES (?)"),
    make: db.prepare("INSERT INTO makes(name) VALUES (?)"),
    model: db.prepare("INSERT INTO models(make_id, name) VALUES (?, ?)"),
    generation: db.prepare("INSERT INTO generations(model_id, name, years_from, years_to) VALUES (?, ?, ?, ?)"),
    modification: db.prepare("INSERT INTO modifications(generation_id, engine, body, drive, year_from, year_to, vin_pattern) VALUES (?, ?, ?, ?, ?, ?, ?)"),
    category: db.prepare("INSERT INTO categories(parent_id, name) VALUES (?, ?)"),
    product: db.prepare("INSERT INTO products(category_id, brand_id, name, oem_code, description) VALUES (?, ?, ?, ?, ?)"),
    sku: db.prepare("INSERT INTO skus(product_id, sku, normalized_sku, barcode, weight, length, width, height) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"),
    cross: db.prepare("INSERT INTO cross_refs(from_sku_id, to_sku_id, relation_type, source) VALUES (?, ?, ?, ?)"),
    fitment: db.prepare("INSERT INTO fitments(sku_id, modification_id, match_type) VALUES (?, ?, ?)"),
    price: db.prepare("INSERT INTO prices(sku_id, currency, amount) VALUES (?, ?, ?)"),
    stock: db.prepare("INSERT INTO stocks(sku_id, location, qty, is_virtual, sla_days) VALUES (?, ?, ?, ?, ?)"),
    user: db.prepare("INSERT INTO users(email, password_hash, role) VALUES (?, ?, ?)")
  };

  const transaction = db.transaction(() => {
    const boschId = insert.brand.run("Bosch").lastInsertRowid as number;
    const valeoId = insert.brand.run("Valeo").lastInsertRowid as number;

    const toyotaId = insert.make.run("Toyota").lastInsertRowid as number;
    const camryModelId = insert.model.run(toyotaId, "Camry").lastInsertRowid as number;
    const camryGenId = insert.generation.run(camryModelId, "XV70", 2017, null).lastInsertRowid as number;
    const camryModId = insert.modification.run(camryGenId, "2.5L", "Sedan", "FWD", 2017, null, "JTNBF3HK#").lastInsertRowid as number;

    const hyundaiId = insert.make.run("Hyundai").lastInsertRowid as number;
    const solarisModelId = insert.model.run(hyundaiId, "Solaris").lastInsertRowid as number;
    const solarisGenId = insert.generation.run(solarisModelId, "II", 2020, null).lastInsertRowid as number;
    const solarisModId = insert.modification.run(solarisGenId, "1.6L", "Sedan", "FWD", 2020, null, "Z94K#").lastInsertRowid as number;

    const catConsumables = insert.category.run(null, "Consumables").lastInsertRowid as number;
    const catFilters = insert.category.run(catConsumables, "Filters").lastInsertRowid as number;
    const catBrakes = insert.category.run(catConsumables, "Brakes").lastInsertRowid as number;

    const oilFilterProdId = insert.product.run(catFilters, boschId, "Oil Filter Bosch 123", "123-ABC", "Oil filter for Toyota/Honda").lastInsertRowid as number;
    const brakePadProdId = insert.product.run(catBrakes, valeoId, "Brake Pads Valeo Safe", "987-ZZZ", "Front axle brake pads").lastInsertRowid as number;

    const oilSku = "123-ABC";
    const oilSkuId = insert.sku.run(oilFilterProdId, oilSku, normalizeSku(oilSku), "4000001", 0.4, 12, 8, 8).lastInsertRowid as number;
    const oilAnalogSku = "123ABC-ALT";
    const oilAnalogSkuId = insert.sku.run(oilFilterProdId, oilAnalogSku, normalizeSku(oilAnalogSku), "4000002", 0.42, 12, 8, 8).lastInsertRowid as number;

    const brakeSku = "987-ZZZ";
    const brakeSkuId = insert.sku.run(brakePadProdId, brakeSku, normalizeSku(brakeSku), "4000003", 6.1, 30, 20, 15).lastInsertRowid as number;

    insert.cross.run(oilSkuId, oilAnalogSkuId, "analog", "seed");
    insert.fitment.run(oilSkuId, camryModId, "exact");
    insert.fitment.run(oilAnalogSkuId, camryModId, "analog");
    insert.fitment.run(brakeSkuId, solarisModId, "exact");

    insert.price.run(oilSkuId, "RUB", 900);
    insert.price.run(oilAnalogSkuId, "RUB", 700);
    insert.price.run(brakeSkuId, "RUB", 2800);

    insert.stock.run(oilSkuId, "main", 5, 0, 1);
    insert.stock.run(oilAnalogSkuId, "supplier", 12, 1, 3);
    insert.stock.run(brakeSkuId, "main", 2, 0, 2);

    // demo users: customer and manager; password: "password"
    insert.user.run("customer@example.com", "$2a$10$CwTycUXWue0Thq9StjUM0uJ8qvEihQ/HVbUaz2YsmiVjCwXTlzYy2", "customer");
    insert.user.run("manager@example.com", "$2a$10$CwTycUXWue0Thq9StjUM0uJ8qvEihQ/HVbUaz2YsmiVjCwXTlzYy2", "manager");

    db.prepare(`INSERT INTO orders(user_id, status, created_at, updated_at, total_amount, currency, delivery_option, address)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(1, "Paid", now, now, 1800, "RUB", "pickup", "Moscow, Lenina 1");
  });

  transaction();
}

export function initDb() {
  if (initialized) return;
  runSchema();
  ensureSeed();
  initialized = true;
}

// initialize immediately so early imports (services) have schema ready
initDb();
