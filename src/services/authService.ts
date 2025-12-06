import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { db } from "../db";
import { config } from "../config";

type UserRow = { id: number; email: string; password_hash: string; role: string };

const getUserStmt = db.prepare<UserRow>("SELECT id, email, password_hash, role FROM users WHERE email = ?");

export function register(email: string, password: string, role: "customer" | "manager" = "customer") {
  const existing = getUserStmt.get(email);
  if (existing) {
    throw new Error("User already exists");
  }
  const hash = bcrypt.hashSync(password, 10);
  const insert = db.prepare("INSERT INTO users(email, password_hash, role) VALUES (?, ?, ?)");
  const id = insert.run(email, hash, role).lastInsertRowid as number;
  return buildAuthResponse({ id, email, role, password_hash: hash });
}

export function login(email: string, password: string) {
  const user = getUserStmt.get(email);
  if (!user) throw new Error("Invalid credentials");
  const ok = bcrypt.compareSync(password, user.password_hash);
  if (!ok) throw new Error("Invalid credentials");
  return buildAuthResponse(user);
}

export function getProfile(userId: number) {
  const row = db.prepare<UserRow>("SELECT id, email, role, password_hash FROM users WHERE id = ?").get(userId);
  if (!row) throw new Error("User not found");
  return { id: row.id, email: row.email, role: row.role };
}

function buildAuthResponse(user: UserRow) {
  const token = jwt.sign({ id: user.id, email: user.email, role: user.role }, config.jwtSecret, { expiresIn: "12h" });
  return {
    token,
    user: { id: user.id, email: user.email, role: user.role }
  };
}
