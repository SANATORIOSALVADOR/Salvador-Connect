import { Router, type IRouter } from "express";
import { sql } from "drizzle-orm";
import { db } from "@salvador/db";

const router: IRouter = Router();

/** Salud: el API responde y la base de datos contesta (lo usan Docker y las pantallas de estado). */
router.get("/health", async (_req, res) => {
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      db.execute(sql`select 1`),
      new Promise((_, rechazar) => {
        timer = setTimeout(() => rechazar(new Error("timeout")), 2500);
      }),
    ]);
    res.json({ status: "ok", db: "ok" });
  } catch {
    res.status(503).json({ status: "error", db: "caida", message: "La base de datos no responde." });
  } finally {
    if (timer) clearTimeout(timer);
  }
});

/**
 * Dirección del sistema por IP (pública): la usa el QR de Cancelaciones. Sale de WEB_BIND (ej. 172.20.1.134:8085)
 * y, si WEB_BIND no trae la IP, de SERVER_IP. El puerto 80 es de otro nginx del servidor.
 */
router.get("/acceso", (_req, res) => {
  const ip0 = (process.env.SERVER_IP || "").trim();
  const ip = /^\d{1,3}(\.\d{1,3}){3}$/.test(ip0) ? ip0 : null;
  const bind = (process.env.WEB_BIND || "").trim();
  const m = bind.match(/^(?:(\d{1,3}(?:\.\d{1,3}){3}):)?(\d{1,5})$/);
  const hostIp = m?.[1] && m[1] !== "0.0.0.0" ? m[1] : ip;
  const puerto = m?.[2] ?? null;
  const ipUrl = hostIp && puerto ? `http://${hostIp}${puerto === "80" ? "" : `:${puerto}`}` : null;
  res.json({ ip, ipUrl });
});

export default router;
