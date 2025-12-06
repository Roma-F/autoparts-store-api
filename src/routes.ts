import { Router } from "express";
import { register, login, getProfile } from "./services/authService";
import { getCategoryTree, getProductBySku, searchParts, vinLookup } from "./services/catalogService";
import { createOrder, getOrderById, listOrders, updateOrderStatus, validateCart } from "./services/orderService";
import { authorizePayment } from "./services/paymentService";
import { runImport } from "./services/importService";
import { requireAuth, requireManager, AuthRequest } from "./middleware/auth";
import { normalizeSku } from "./utils";

export const router = Router();

router.post("/api/auth/register", (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.status(400).json({ error: "email and password required" });
  try {
    const result = register(email, password);
    res.status(201).json(result);
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

router.post("/api/auth/login", (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.status(400).json({ error: "email and password required" });
  try {
    const result = login(email, password);
    res.json(result);
  } catch (err: any) {
    res.status(401).json({ error: err.message });
  }
});

router.get("/api/profile", requireAuth, (req: AuthRequest, res) => {
  try {
    const profile = getProfile(req.user!.id);
    res.json(profile);
  } catch (err: any) {
    res.status(404).json({ error: err.message });
  }
});

router.get("/api/catalog/tree", (_req, res) => {
  res.json(getCategoryTree());
});

router.get("/api/search", (req, res) => {
  const q = (req.query.q as string) || "";
  if (!q) return res.status(400).json({ error: "q is required" });
  res.json(searchParts(q));
});

router.get("/api/products/:sku", (req, res) => {
  const sku = req.params.sku;
  const product = getProductBySku(sku);
  if (!product) return res.status(404).json({ error: "Not found" });
  res.json(product);
});

router.get("/api/vin/:vin", (req, res) => {
  const vin = req.params.vin;
  const match = vinLookup(vin);
  if (!match) return res.status(404).json({ error: "No fitment found" });
  res.json(match);
});

router.post("/api/cart/validate", (req, res) => {
  const { items } = req.body;
  if (!Array.isArray(items)) return res.status(400).json({ error: "items required" });
  try {
    const result = validateCart(items);
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

router.post("/api/orders", requireAuth, (req: AuthRequest, res) => {
  const { items, deliveryOption, address } = req.body;
  if (!Array.isArray(items) || items.length === 0) return res.status(400).json({ error: "items required" });
  try {
    const order = createOrder(req.user!.id, items, deliveryOption, address);
    res.status(201).json(order);
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

router.get("/api/orders/:id", requireAuth, (req: AuthRequest, res) => {
  const orderId = parseInt(req.params.id, 10);
  const order = getOrderById(orderId);
  if (!order) return res.status(404).json({ error: "Order not found" });
  if (order.user_id !== req.user!.id && req.user!.role !== "manager") {
    return res.status(403).json({ error: "Forbidden" });
  }
  res.json(order);
});

router.post("/api/payments/authorize", requireAuth, (req: AuthRequest, res) => {
  const { orderId, amount } = req.body;
  if (!orderId || typeof amount !== "number") return res.status(400).json({ error: "orderId and amount required" });
  try {
    const result = authorizePayment(orderId, amount);
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

router.get("/api/admin/orders", requireAuth, requireManager, (_req, res) => {
  res.json(listOrders());
});

router.patch("/api/admin/orders/:id", requireAuth, requireManager, (req, res) => {
  const id = parseInt(req.params.id, 10);
  const { status } = req.body;
  if (!status) return res.status(400).json({ error: "status required" });
  const updated = updateOrderStatus(id, status);
  res.json(updated);
});

router.post("/api/admin/import", requireAuth, requireManager, (req, res) => {
  const { xml } = req.body;
  if (!xml) return res.status(400).json({ error: "xml payload required" });
  try {
    const result = runImport("manual", xml);
    res.status(201).json(result);
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

router.post("/api/admin/products", requireAuth, requireManager, (req, res) => {
  const { sku, name, brand, category, price, stock } = req.body;
  if (!sku || !name || !brand || !category) return res.status(400).json({ error: "sku, name, brand, category required" });

  try {
    // reuse import pipeline for simplicity
    const xml = `<import><products><item sku="${sku}" brand="${brand}" category="${category}"><name>${name}</name>${
      price ? `<price currency="${price.currency || "RUB"}">${price.amount}</price>` : ""
    }${stock ? `<stock location="${stock.location || "manual"}" qty="${stock.qty}" />` : ""}</item></products></import>`;
    const result = runImport("admin-manual", xml);
    res.status(201).json(result);
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

router.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});
