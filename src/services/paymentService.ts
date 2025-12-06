import { db } from "../db";
import { nowIso } from "../utils";
import { getOrderById, releaseStock, updateOrderStatus } from "./orderService";

export function authorizePayment(orderId: number, amount: number) {
  const order = getOrderById(orderId);
  if (!order) throw new Error("Order not found");
  if (order.status !== "PendingPayment") throw new Error("Order not awaiting payment");

  const success = Math.abs(order.total_amount - amount) < 0.001;
  const status = success ? "authorized" : "declined";
  const now = nowIso();

  db.prepare("INSERT INTO payments(order_id, status, provider, payload, created_at) VALUES (?, ?, ?, ?, ?)")
    .run(orderId, status.toUpperCase(), "mock", JSON.stringify({ requested: amount }), now);

  if (success) {
    updateOrderStatus(orderId, "Paid");
  } else {
    releaseStock(orderId);
    updateOrderStatus(orderId, "Declined");
  }

  return { orderId, status: success ? "authorized" : "declined" };
}
