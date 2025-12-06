import { db } from "../db";
import { normalizeSku, nowIso } from "../utils";

type CartItemInput = { sku: string; qty: number; modificationId?: number };

function findSkuRow(normalized: string) {
  return db
    .prepare(
      `SELECT s.id, s.sku, p.name as product_name, b.name as brand, pr.amount as price, pr.currency
       FROM skus s
       JOIN products p ON p.id = s.product_id
       JOIN brands b ON b.id = p.brand_id
       LEFT JOIN prices pr ON pr.sku_id = s.id
       WHERE s.normalized_sku = ?`
    )
    .get(normalized);
}

export function validateCart(items: CartItemInput[]) {
  const summary: any[] = [];
  let total = 0;
  items.forEach((item) => {
    const normalized = normalizeSku(item.sku);
    const skuRow = findSkuRow(normalized);
    if (!skuRow) {
      summary.push({ sku: item.sku, ok: false, issues: ["SKU not found"] });
      return;
    }

    const issues: string[] = [];

    const fitmentCount = db
      .prepare(
        `SELECT COUNT(1) as cnt FROM fitments WHERE sku_id = ? AND (? IS NULL OR modification_id = ?)`
      )
      .get(skuRow.id, item.modificationId ?? null, item.modificationId ?? null).cnt as number;
    if (item.modificationId && fitmentCount === 0) {
      issues.push("No fitment for selected modification");
    }

    const stock = db.prepare("SELECT SUM(qty) as qty FROM stocks WHERE sku_id = ?").get(skuRow.id).qty as number | null;
    if (!stock || stock < item.qty) {
      issues.push("Insufficient stock");
    }

    const price = skuRow.price ?? 0;
    if (typeof price === "number") {
      total += price * item.qty;
    }

    summary.push({ sku: item.sku, ok: issues.length === 0, issues, price, currency: skuRow.currency || "RUB" });
  });

  return { items: summary, total };
}

export function createOrder(userId: number, items: CartItemInput[], deliveryOption?: string, address?: string) {
  if (!items.length) throw new Error("Cart is empty");

  const validation = validateCart(items);
  const hasIssues = validation.items.some((i: any) => !i.ok);
  if (hasIssues) throw new Error("Cart validation failed");

  const insertOrder = db.prepare(
    `INSERT INTO orders(user_id, status, created_at, updated_at, total_amount, currency, delivery_option, address)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const insertItem = db.prepare(
    `INSERT INTO order_items(order_id, sku_id, qty, price_amount, price_currency)
     VALUES (?, ?, ?, ?, ?)`
  );

  const txn = db.transaction(() => {
    const now = nowIso();
    const orderId = insertOrder.run(userId, "PendingPayment", now, now, validation.total, "RUB", deliveryOption, address)
      .lastInsertRowid as number;

    items.forEach((item) => {
      const normalized = normalizeSku(item.sku);
      const skuRow = findSkuRow(normalized);
      if (!skuRow) throw new Error(`SKU not found: ${item.sku}`);
      insertItem.run(orderId, skuRow.id, item.qty, skuRow.price || 0, skuRow.currency || "RUB");

      const stockRow = db.prepare("SELECT id, qty FROM stocks WHERE sku_id = ? ORDER BY is_virtual ASC, qty DESC LIMIT 1").get(skuRow.id) as
        | { id: number; qty: number }
        | undefined;
      if (!stockRow || stockRow.qty < item.qty) throw new Error(`Insufficient stock for ${item.sku}`);
      db.prepare("UPDATE stocks SET qty = qty - ? WHERE id = ?").run(item.qty, stockRow.id);
    });

    return orderId;
  });

  const orderId = txn();
  return getOrderById(orderId);
}

export function getOrderById(orderId: number) {
  const order = db
    .prepare("SELECT id, user_id, status, created_at, updated_at, total_amount, currency, delivery_option, address FROM orders WHERE id = ?")
    .get(orderId);
  if (!order) return null;
  const items = db
    .prepare(
      `SELECT oi.qty, oi.price_amount, oi.price_currency, s.sku, p.name as product_name
       FROM order_items oi
       JOIN skus s ON s.id = oi.sku_id
       JOIN products p ON p.id = s.product_id
       WHERE oi.order_id = ?`
    )
    .all(orderId);
  return { ...order, items };
}

export function listOrders() {
  return db
    .prepare("SELECT id, user_id, status, created_at, updated_at, total_amount, currency FROM orders ORDER BY created_at DESC LIMIT 100")
    .all();
}

export function updateOrderStatus(orderId: number, status: string) {
  db.prepare("UPDATE orders SET status = ?, updated_at = ? WHERE id = ?").run(status, nowIso(), orderId);
  return getOrderById(orderId);
}

export function releaseStock(orderId: number) {
  const items = db
    .prepare("SELECT sku_id, qty FROM order_items WHERE order_id = ?")
    .all(orderId) as { sku_id: number; qty: number }[];
  const txn = db.transaction(() => {
    items.forEach((item) => {
      db.prepare("UPDATE stocks SET qty = qty + ? WHERE sku_id = ?").run(item.qty, item.sku_id);
    });
  });
  txn();
}
