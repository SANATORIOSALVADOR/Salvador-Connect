import { Router, type IRouter, type Request, type Response } from "express";
import { and, asc, desc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import {
  appSettingsTable,
  db,
  guardiaFichajeImportacionesTable,
  guardiaFichajesTable,
  guardiaJustificacionesTable,
  guardiasTable,
  profesionalesTable,
  sectorsTable,
} from "@salvador/db";
import { requireAccion, requireAuth, requireModuleAccess, visibleSectorIds } from "../lib/auth";
import { buscarProfesional, compararPersona, totalizar, type FichajeCH, type GuardiaCH } from "../lib/control-horario";

// Guardias Médicas → Control horario: se importan los fichajes del reloj (Excel) y se comparan con las guardias
// cargadas. Queda histórico por mes. Permisos (módulo guardias): "control" (ver la solapa), "control_importar"
// (importar, vincular personas y tolerancia) y "control_justificar" (justificar diferencias).

const router: IRouter = Router();
router.use("/control-horario", requireAuth, requireModuleAccess("guardias", { porRuta: true }));

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const HORA = /^([01]?\d|2[0-3]):[0-5]\d$/;
const MES = /^\d{4}-(0[1-9]|1[0-2])$/;
const CLAVE = "control_horario";
const quien = (req: Request) => req.authUser!.name || req.authUser!.username;

function personKey(name: string): string {
  return (name || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}
const addDays = (iso: string, n: number) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};
const finDeMes = (mes: string) => {
  const [y, m] = mes.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};
const hh = (v: unknown) => {
  const t = String(v ?? "").trim();
  if (!HORA.test(t)) return null;
  const [h, m] = t.split(":");
  return `${h.padStart(2, "0")}:${m}`;
};

async function config(): Promise<{ toleranciaMin: number }> {
  const [row] = await db.select().from(appSettingsTable).where(eq(appSettingsTable.key, CLAVE)).limit(1);
  const t = Number((row?.value as { toleranciaMin?: unknown } | undefined)?.toleranciaMin);
  return { toleranciaMin: Number.isFinite(t) && t >= 0 ? t : 10 };
}

function h(fn: (req: Request, res: Response) => Promise<void>, msg: string) {
  return async (req: Request, res: Response) => {
    try {
      await fn(req, res);
    } catch (err) {
      console.error("[control-horario]", err);
      if (!res.headersSent) res.status(500).json({ message: msg });
    }
  };
}

// ===== Comparativa de un mes =====

router.get(
  "/control-horario",
  requireAccion("guardias", "control"),
  h(async (req, res) => {
    const hoy = new Date().toISOString().slice(0, 7);
    const mes = MES.test(String(req.query.mes ?? "")) ? String(req.query.mes) : hoy;
    const desde = `${mes}-01`;
    const hasta = finDeMes(mes);
    const vis = visibleSectorIds(req.authUser, "guardias");
    const { toleranciaMin } = await config();

    const profs = await db.select({ id: profesionalesTable.id, name: profesionalesTable.name, legajo: profesionalesTable.legajo, nameKey: profesionalesTable.nameKey }).from(profesionalesTable);
    const porKey = new Map(profs.map((p) => [p.nameKey, p.id]));
    const porId = new Map(profs.map((p) => [p.id, p]));

    // Guardias que empiezan en el mes (de los sectores que ve).
    const gRows = await db
      .select({ g: guardiasTable, sector: sectorsTable.name })
      .from(guardiasTable)
      .leftJoin(sectorsTable, eq(guardiasTable.sectorId, sectorsTable.id))
      .where(and(gte(guardiasTable.date, desde), lte(guardiasTable.date, hasta), vis ? inArray(guardiasTable.sectorId, vis.length ? vis : [-1]) : undefined))
      .orderBy(asc(guardiasTable.date), asc(guardiasTable.startTime));
    const guardias: (GuardiaCH & { nombre: string })[] = [];
    for (const { g, sector } of gRows) {
      const pid = g.professionalId ?? porKey.get(personKey(g.professionalName));
      if (!pid) continue;
      guardias.push({ id: g.id, profesionalId: pid, nombre: g.professionalName, fecha: g.date, fechaFin: g.endDate ?? g.date, inicio: g.startTime, fin: g.endTime, modalidad: g.modality, sector: sector ?? "" });
    }

    const fRows = await db.select().from(guardiaFichajesTable).where(and(gte(guardiaFichajesTable.fecha, desde), lte(guardiaFichajesTable.fecha, hasta))).orderBy(asc(guardiaFichajesTable.fecha), asc(guardiaFichajesTable.entrada));
    const justRows = await db.select().from(guardiaJustificacionesTable).where(and(gte(guardiaJustificacionesTable.fecha, desde), lte(guardiaJustificacionesTable.fecha, addDays(hasta, 1))));
    const just = new Map(justRows.map((j) => [`${j.profesionalId}:${j.fecha}`, j]));

    // Personas: las que tienen guardias visibles y, si ve todos los sectores, también las que solo ficharon.
    const ids = new Set<number>(guardias.map((g) => g.profesionalId));
    if (!vis) for (const f of fRows) if (f.profesionalId) ids.add(f.profesionalId);

    const personas = [...ids]
      .map((pid) => {
        const p = porId.get(pid);
        const gs = guardias.filter((g) => g.profesionalId === pid);
        const fs: FichajeCH[] = fRows.filter((f) => f.profesionalId === pid).map((f) => ({ id: f.id, profesionalId: pid, fecha: f.fecha, entrada: f.entrada, salida: f.salida, minutos: f.minutos }));
        const { filas } = compararPersona(gs, fs, toleranciaMin);
        const conJust = filas.map((f) => {
          const j = just.get(`${pid}:${f.fecha}`);
          return { ...f, justificada: Boolean(j), justificacion: j ? { nota: j.nota, por: j.por, at: j.updatedAt } : null };
        });
        return { profesionalId: pid, nombre: p?.name ?? gs[0]?.nombre ?? "—", legajo: p?.legajo ?? "", tieneFichajes: fs.length > 0, filas: conJust, totales: totalizar(conJust) };
      })
      .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));

    // Fichajes del reloj que todavía no se vincularon con un profesional.
    const sueltos = new Map<string, { legajo: string; nombre: string; fichajes: number }>();
    for (const f of fRows)
      if (!f.profesionalId) {
        const x = sueltos.get(f.legajo) ?? { legajo: f.legajo, nombre: f.nombre, fichajes: 0 };
        x.fichajes++;
        sueltos.set(f.legajo, x);
      }
    const sinVincular = vis ? [] : [...sueltos.values()].map((s) => ({ ...s, sugerido: buscarProfesional(s.nombre, profs.filter((p) => !p.legajo))?.id ?? null }));

    const meses = await db.execute<{ mes: string }>(sql`SELECT DISTINCT to_char(fecha, 'YYYY-MM') AS mes FROM guardia_fichajes ORDER BY 1 DESC`);
    const importaciones = await db
      .select()
      .from(guardiaFichajeImportacionesTable)
      .where(and(lte(guardiaFichajeImportacionesTable.desde, hasta), gte(guardiaFichajeImportacionesTable.hasta, desde)))
      .orderBy(desc(guardiaFichajeImportacionesTable.createdAt));

    res.json({
      mes,
      desde,
      hasta,
      toleranciaMin,
      personas,
      totales: totalizar(personas.flatMap((p) => p.filas)),
      sinVincular,
      profesionales: profs.map((p) => ({ id: p.id, name: p.name, legajo: p.legajo })).sort((a, b) => a.name.localeCompare(b.name, "es")),
      meses: ((meses as unknown as { rows?: { mes: string }[] }).rows ?? (meses as unknown as { mes: string }[])).map((r) => r.mes),
      importaciones,
    });
  }, "No se pudo armar el control horario."),
);

// ===== Importar fichajes =====

type FilaImport = { legajo: string; nombre: string; fecha: string; entrada: string | null; salida: string | null; minutos: number | null };

router.post(
  "/control-horario/importar",
  requireAccion("guardias", "control_importar"),
  h(async (req, res) => {
    const b = req.body ?? {};
    const lista: unknown[] = Array.isArray(b.filas) ? b.filas : [];
    if (!lista.length) {
      res.status(400).json({ message: "El archivo no trae fichajes." });
      return;
    }
    if (lista.length > 20000) {
      res.status(400).json({ message: "Demasiadas filas en un solo archivo." });
      return;
    }
    const filas: FilaImport[] = [];
    for (const x of lista as Record<string, unknown>[]) {
      const legajo = String(x.legajo ?? "").trim().slice(0, 30);
      const fecha = String(x.fecha ?? "").slice(0, 10);
      if (!legajo || !FECHA.test(fecha)) continue;
      const minutos = x.minutos == null || x.minutos === "" ? null : Math.round(Number(x.minutos));
      filas.push({
        legajo,
        nombre: String(x.nombre ?? "").replace(/\s+/g, " ").trim().slice(0, 120),
        fecha,
        entrada: hh(x.entrada),
        salida: hh(x.salida),
        minutos: minutos != null && Number.isFinite(minutos) && minutos > 0 && minutos < 72 * 60 ? minutos : null,
      });
    }
    if (!filas.length) {
      res.status(400).json({ message: "No se reconocieron fichajes válidos (legajo y fecha)." });
      return;
    }
    const fechas = filas.map((f) => f.fecha).sort();
    const desde = FECHA.test(String(b.desde ?? "")) ? String(b.desde) : fechas[0];
    const hasta = FECHA.test(String(b.hasta ?? "")) ? String(b.hasta) : fechas[fechas.length - 1];
    const legajos = [...new Set(filas.map((f) => f.legajo))];

    // Vincular: primero por legajo ya guardado; si no, por nombre (único y sin legajo todavía) y se guarda el legajo.
    const profs = await db.select({ id: profesionalesTable.id, name: profesionalesTable.name, legajo: profesionalesTable.legajo }).from(profesionalesTable);
    const porLegajo = new Map(profs.filter((p) => p.legajo).map((p) => [p.legajo, p.id]));
    const libres = profs.filter((p) => !p.legajo);
    const vinculo = new Map<string, number>();
    let nuevos = 0;
    for (const lg of legajos) {
      const ya = porLegajo.get(lg);
      if (ya) {
        vinculo.set(lg, ya);
        continue;
      }
      const nombre = filas.find((f) => f.legajo === lg)!.nombre;
      const p = buscarProfesional(nombre, libres);
      if (p) {
        await db.update(profesionalesTable).set({ legajo: lg }).where(eq(profesionalesTable.id, p.id));
        libres.splice(libres.indexOf(p), 1);
        vinculo.set(lg, p.id);
        nuevos++;
      }
    }

    const imp = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(guardiaFichajeImportacionesTable)
        .values({
          archivo: String(b.archivo ?? "").slice(0, 200),
          area: String(b.area ?? "").slice(0, 80),
          desde,
          hasta,
          personas: legajos.length,
          fichajes: filas.length,
          importadoPorId: req.authUser!.id,
          importadoPor: quien(req),
        })
        .returning();
      // Reemplaza lo que ya había de esas personas en esas fechas (volver a importar no duplica).
      await tx.delete(guardiaFichajesTable).where(and(inArray(guardiaFichajesTable.legajo, legajos), gte(guardiaFichajesTable.fecha, desde), lte(guardiaFichajesTable.fecha, hasta)));
      for (let i = 0; i < filas.length; i += 500) {
        await tx.insert(guardiaFichajesTable).values(
          filas.slice(i, i + 500).map((f) => ({ importacionId: row.id, legajo: f.legajo, nombre: f.nombre, profesionalId: vinculo.get(f.legajo) ?? null, fecha: f.fecha, entrada: f.entrada, salida: f.salida, minutos: f.minutos })),
        );
      }
      return row;
    });
    res.status(201).json({ importacion: imp, personas: legajos.length, fichajes: filas.length, vinculadas: vinculo.size, vinculadasNuevas: nuevos, sinVincular: legajos.length - vinculo.size, desde, hasta });
  }, "No se pudo importar el archivo."),
);

/** Vincular (o desvincular) un legajo del reloj con un profesional. */
router.post(
  "/control-horario/vincular",
  requireAccion("guardias", "control_importar"),
  h(async (req, res) => {
    const legajo = String(req.body?.legajo ?? "").trim();
    const pid = req.body?.profesionalId == null ? null : Number(req.body.profesionalId);
    if (!legajo || (pid != null && !Number.isInteger(pid))) {
      res.status(400).json({ message: "Elegí el profesional." });
      return;
    }
    if (pid != null) {
      const [p] = await db.select({ id: profesionalesTable.id }).from(profesionalesTable).where(eq(profesionalesTable.id, pid)).limit(1);
      if (!p) {
        res.status(404).json({ message: "Profesional no encontrado." });
        return;
      }
    }
    await db.update(profesionalesTable).set({ legajo: "" }).where(eq(profesionalesTable.legajo, legajo));
    if (pid != null) {
      await db.update(guardiaFichajesTable).set({ profesionalId: null }).where(eq(guardiaFichajesTable.profesionalId, pid));
      await db.update(profesionalesTable).set({ legajo }).where(eq(profesionalesTable.id, pid));
    }
    await db.update(guardiaFichajesTable).set({ profesionalId: pid }).where(eq(guardiaFichajesTable.legajo, legajo));
    res.json({ ok: true });
  }, "No se pudo vincular."),
);

router.put(
  "/control-horario/config",
  requireAccion("guardias", "control_importar"),
  h(async (req, res) => {
    const t = Math.round(Number(req.body?.toleranciaMin));
    if (!Number.isFinite(t) || t < 0 || t > 120) {
      res.status(400).json({ message: "La tolerancia tiene que ser entre 0 y 120 minutos." });
      return;
    }
    await db
      .insert(appSettingsTable)
      .values({ key: CLAVE, value: { toleranciaMin: t } })
      .onConflictDoUpdate({ target: appSettingsTable.key, set: { value: { toleranciaMin: t }, updatedAt: new Date() } });
    res.json({ toleranciaMin: t });
  }, "No se pudo guardar la tolerancia."),
);

/** Justificar la diferencia de un día (nota vacía = quitar la justificación). */
router.put(
  "/control-horario/justificar",
  requireAccion("guardias", "control_justificar"),
  h(async (req, res) => {
    const pid = Number(req.body?.profesionalId);
    const fecha = String(req.body?.fecha ?? "");
    const nota = String(req.body?.nota ?? "").trim().slice(0, 500);
    if (!Number.isInteger(pid) || !FECHA.test(fecha)) {
      res.status(400).json({ message: "Datos incompletos." });
      return;
    }
    if (!nota) {
      await db.delete(guardiaJustificacionesTable).where(and(eq(guardiaJustificacionesTable.profesionalId, pid), eq(guardiaJustificacionesTable.fecha, fecha)));
      res.json({ ok: true, justificada: false });
      return;
    }
    await db
      .insert(guardiaJustificacionesTable)
      .values({ profesionalId: pid, fecha, nota, por: quien(req) })
      .onConflictDoUpdate({ target: [guardiaJustificacionesTable.profesionalId, guardiaJustificacionesTable.fecha], set: { nota, por: quien(req), updatedAt: new Date() } });
    res.json({ ok: true, justificada: true });
  }, "No se pudo guardar la justificación."),
);

/** Borrar un archivo importado (con sus fichajes), por ej. si se subió el mes equivocado. */
router.delete(
  "/control-horario/importaciones/:id",
  requireAccion("guardias", "control_importar"),
  h(async (req, res) => {
    const id = Number(req.params.id);
    const borradas = Number.isInteger(id) ? await db.delete(guardiaFichajeImportacionesTable).where(eq(guardiaFichajeImportacionesTable.id, id)).returning({ id: guardiaFichajeImportacionesTable.id }) : [];
    if (!borradas.length) {
      res.status(404).json({ message: "Importación no encontrada." });
      return;
    }
    res.status(204).end();
  }, "No se pudo borrar la importación."),
);

export default router;
