import { db } from "../db";
import { normalizeSku, normalizeVin } from "../utils";

type CategoryRow = { id: number; parent_id: number | null; name: string };

export function getCategoryTree() {
  const rows = db.prepare<CategoryRow>("SELECT id, parent_id, name FROM categories").all();
  const byId: Record<number, { id: number; name: string; children: any[] }> = {};
  rows.forEach((r) => {
    byId[r.id] = { id: r.id, name: r.name, children: [] };
  });
  const roots: any[] = [];
  rows.forEach((r) => {
    if (r.parent_id && byId[r.parent_id]) {
      byId[r.parent_id].children.push(byId[r.id]);
    } else {
      roots.push(byId[r.id]);
    }
  });
  return roots;
}

export function searchParts(query: string) {
  const normalized = normalizeSku(query);
  const like = `%${normalized}%`;
  const nameLike = `%${query}%`;
  const rows = db
    .prepare(
      `SELECT s.sku, p.name as product_name, b.name as brand, c.name as category, pr.amount as price, pr.currency, st.qty
       FROM skus s
       JOIN products p ON p.id = s.product_id
       JOIN brands b ON b.id = p.brand_id
       JOIN categories c ON c.id = p.category_id
       LEFT JOIN prices pr ON pr.sku_id = s.id
       LEFT JOIN stocks st ON st.sku_id = s.id
       WHERE s.normalized_sku LIKE ? OR p.name LIKE ? OR b.name LIKE ?
       GROUP BY s.id
       LIMIT 50`
    )
    .all(like, nameLike, nameLike);
  return rows;
}

export function getProductBySku(sku: string) {
  const normalized = normalizeSku(sku);
  const product = db
    .prepare(
      `SELECT s.id as sku_id, s.sku, p.id as product_id, p.name as product_name, p.description, p.oem_code, b.name as brand,
        c.name as category, pr.amount as price, pr.currency
       FROM skus s
       JOIN products p ON p.id = s.product_id
       JOIN brands b ON b.id = p.brand_id
       JOIN categories c ON c.id = p.category_id
       LEFT JOIN prices pr ON pr.sku_id = s.id
       WHERE s.normalized_sku = ?`
    )
    .get(normalized);
  if (!product) return null;

  const stocks = db
    .prepare("SELECT location, qty, is_virtual, sla_days FROM stocks WHERE sku_id = ?")
    .all(product.sku_id);

  const fitments = db
    .prepare(
      `SELECT f.match_type, m.id as modification_id, g.name as generation, m.engine, m.body, m.drive, m.year_from, m.year_to
       FROM fitments f
       JOIN modifications m ON m.id = f.modification_id
       JOIN generations g ON g.id = m.generation_id
       WHERE f.sku_id = ?`
    )
    .all(product.sku_id);

  const crossRefs = db
    .prepare(
      `SELECT s2.sku, p2.name as product_name, cr.relation_type
       FROM cross_refs cr
       JOIN skus s1 ON s1.id = cr.from_sku_id
       JOIN skus s2 ON s2.id = cr.to_sku_id
       JOIN products p2 ON p2.id = s2.product_id
       WHERE cr.from_sku_id = ?`
    )
    .all(product.sku_id);

  return { ...product, stocks, fitments, crossRefs };
}

export function vinLookup(vin: string) {
  const normalizedVin = normalizeVin(vin);
  const candidates = db
    .prepare(
      `SELECT m.id as modification_id, m.engine, m.body, m.drive, g.name as generation, mk.name as make, md.name as model
       FROM modifications m
       JOIN generations g ON g.id = m.generation_id
       JOIN models md ON md.id = g.model_id
       JOIN makes mk ON mk.id = md.make_id
       WHERE m.vin_pattern IS NOT NULL`
    )
    .all();
  const match = candidates.find((m) => m.vin_pattern && normalizedVin.startsWith(m.vin_pattern.replace("#", "")));
  if (!match) return null;
  const skus = db
    .prepare(
      `SELECT s.sku, p.name as product_name, b.name as brand, pr.amount as price, pr.currency
       FROM fitments f
       JOIN skus s ON s.id = f.sku_id
       JOIN products p ON p.id = s.product_id
       JOIN brands b ON b.id = p.brand_id
       LEFT JOIN prices pr ON pr.sku_id = s.id
       WHERE f.modification_id = ?`
    )
    .all(match.modification_id);

  return { modification: match, skus };
}
