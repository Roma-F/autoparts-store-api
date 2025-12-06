import { XMLParser } from "fast-xml-parser";
import { db } from "../db";
import { normalizeSku, nowIso } from "../utils";
import fs from "fs";
import path from "path";

type ProductInput = {
  sku: string;
  brand: string;
  category: string;
  name: string;
  price?: { amount: number; currency?: string };
  stock?: { location: string; qty: number; sla_days?: number; is_virtual?: boolean };
};

export function runImport(source: string, xmlText: string) {
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: "",
    allowBooleanAttributes: true
  });
  const startedAt = nowIso();
  const importId = db
    .prepare("INSERT INTO imports(source, started_at, status) VALUES (?, ?, ?)")
    .run(source, startedAt, "IN_PROGRESS").lastInsertRowid as number;
  try {
    const parsed = parser.parse(xmlText);
    const items: ProductInput[] = normalizeImportShape(parsed);
    const stats = applyImport(items);
    db.prepare("UPDATE imports SET status = ?, finished_at = ? WHERE id = ?").run("DONE", nowIso(), importId);
    return { importId, stats };
  } catch (err: any) {
    db.prepare("UPDATE imports SET status = ?, finished_at = ?, errors_json = ? WHERE id = ?").run(
      "FAILED",
      nowIso(),
      JSON.stringify({ message: err?.message || String(err) }),
      importId
    );
    throw err;
  }
}

export function importFile(filePath: string, source?: string) {
  const xmlText = fs.readFileSync(filePath, "utf-8");
  const name = source || path.basename(filePath);
  return runImport(name, xmlText);
}

function normalizeImportShape(parsed: any): ProductInput[] {
  // expected minimal shape: { import: { products: { item: [{sku, brand, category, name, price: {amount,@currency}, stock:{qty,location}}]}}}
  const items = parsed?.import?.products?.item;
  if (!items) throw new Error("Invalid XML structure: expected import > products > item");
  const arr = Array.isArray(items) ? items : [items];
  return arr.map((item: any) => {
    const priceNode = item.price;
    const stockNode = item.stock;
    return {
      sku: item.sku,
      brand: item.brand,
      category: item.category || "Imported",
      name: item.name,
      price: priceNode
        ? { amount: parseFloat(priceNode["#text"] ?? priceNode.amount ?? priceNode), currency: priceNode.currency || "RUB" }
        : undefined,
      stock: stockNode
        ? {
            location: stockNode.location || "import",
            qty: parseInt(stockNode.qty || stockNode["#text"] || "0", 10),
            sla_days: stockNode.sla_days ? parseInt(stockNode.sla_days, 10) : 3,
            is_virtual: stockNode.is_virtual ? Boolean(stockNode.is_virtual) : true
          }
        : undefined
    };
  });
}

function applyImport(items: ProductInput[]) {
  const insertBrand = db.prepare("INSERT OR IGNORE INTO brands(name) VALUES (?)");
  const insertCategory = db.prepare("INSERT OR IGNORE INTO categories(parent_id, name) VALUES (?, ?)");
  const findBrandId = db.prepare("SELECT id FROM brands WHERE name = ?");
  const findSku = db.prepare("SELECT id FROM skus WHERE normalized_sku = ?");

  const insertProduct = db.prepare("INSERT INTO products(category_id, brand_id, name, oem_code, description) VALUES (?, ?, ?, ?, ?)");
  const insertSku = db.prepare(
    "INSERT INTO skus(product_id, sku, normalized_sku, barcode, weight, length, width, height) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
  );
  const insertPrice = db.prepare("INSERT INTO prices(sku_id, currency, amount) VALUES (?, ?, ?)");
  const insertStock = db.prepare("INSERT INTO stocks(sku_id, location, qty, is_virtual, sla_days) VALUES (?, ?, ?, ?, ?)");

  let inserted = 0;
  const tx = db.transaction(() => {
    items.forEach((item) => {
      insertBrand.run(item.brand);
      const brandId = (findBrandId.get(item.brand) as { id: number }).id;
      insertCategory.run(null, item.category);
      const categoryId = (db.prepare("SELECT id FROM categories WHERE name = ?").get(item.category) as { id: number }).id;

      const normalized = normalizeSku(item.sku);
      const existingSku = findSku.get(normalized) as { id: number } | undefined;
      if (existingSku) return;

      const productId = insertProduct.run(categoryId, brandId, item.name, null, null).lastInsertRowid as number;
      const skuId = insertSku.run(productId, item.sku, normalized, null, null, null, null, null).lastInsertRowid as number;
      if (item.price) {
        insertPrice.run(skuId, item.price.currency || "RUB", item.price.amount);
      }
      if (item.stock) {
        insertStock.run(skuId, item.stock.location, item.stock.qty, item.stock.is_virtual ? 1 : 0, item.stock.sla_days || 3);
      }
      inserted += 1;
    });
  });
  tx();
  return { inserted, total: items.length };
}
