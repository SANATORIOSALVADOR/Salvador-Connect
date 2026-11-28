import { Router, type IRouter, type Request, type RequestHandler } from "express";
import { and, desc, eq, gte, ilike, inArray, lte, ne, or, sql, type SQL } from "drizzle-orm";
import { db, medCancelacionesTable, type DiaCancelacion, type EventoCancelacion } from "@salvador/db";
import { can, hoyIso, requireAccion, requireAuth, requireModuleAccess } from "../lib/auth";
import { addDaysIso, Feriados } from "../lib/administracion";
import {
  ANTICIPACION_MINIMA,
  ESTADO_LABEL,
  ESTADOS,
  habilesEntre,
  idDeNumero,
  MOTIVO_LABEL,
  MOTIVOS,
  numeroTramite,
  PIDE_CONSTANCIA,
  primerDiaSinExcepcion,
  resumenCancelaciones,
  ESTADOS_CENTRAL,
  type Estado,
  type Motivo,
} from "../lib/cancelaciones";

// Medical → Cancelaciones Médicos.
//  - /publico/cancelaciones: formulario que el médico abre con el QR (sin usuario; solo red interna).
//    Pide el pedido y deja consultarlo con número de trámite + DNI.
//  - /cancelaciones (módulo «cancelaciones»): quien recibe los pedidos los analiza, acepta o rechaza y envía las
//    aceptadas a Central de Turnos con una nota interna.
//  - /turnos (módulo «turnos», Central de Turnos): cancela la agenda en el sistema de agendas y lo confirma
//    (o la devuelve si no se puede).

const router: IRouter = Router();

type Fila = typeof medCancelacionesTable.$inferSelect;

const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/;
const HORA_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const MAX_DIAS = 62;

function limpio(v: unknown, max = 200): string {
  return String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}
function textoLargo(v: unknown, max = 2000): string {
  return String(v ?? "").replace(/\r\n/g, "\n").replace(/[ \t]+/g, " ").trim().slice(0, max);
}
function fechaValida(v: unknown): string | null {
  const t = String(v ?? "").slice(0, 10);
  return FECHA_RE.test(t) && !Number.isNaN(Date.parse(t + "T12:00:00Z")) && new Date(t + "T12:00:00Z").toISOString().slice(0, 10) === t ? t : null;
}
const soloDigitos = (v: unknown) => String(v ?? "").replace(/\D/g, "");

/** Límite simple por IP (en memoria): evita que el formulario público se use para inundar la bandeja. */
function limite(max: number, ventanaMs: number, mensaje: string): RequestHandler {
  const hits = new Map<string, number[]>();
  return (req, res, next) => {
    const ip = req.ip || "?";
    const ahora = Date.now();
    const lista = (hits.get(ip) || []).filter((t) => ahora - t < ventanaMs);
    if (lista.length >= max) {
      res.status(429).json({ message: mensaje });
      return;
    }
    lista.push(ahora);
    hits.set(ip, lista);
    if (hits.size > 5000) for (const [k, v] of hits) if (!v.some((t) => ahora - t < ventanaMs)) hits.delete(k);
    next();
  };
}

function evento(quien: string, accion: string, detalle?: string): EventoCancelacion {
  return { at: new Date().toISOString(), quien, accion, ...(detalle ? { detalle } : {}) };
}

/** Lo que ve el médico al consultar su trámite (sin notas internas ni quién lo resolvió). */
function vistaPublica(f: Fila) {
  return {
    numero: numeroTramite(f.id),
    estado: f.estado,
    estadoLabel: f.estado === "aceptada" || f.estado === "en_central" ? "Aceptada" : f.estado === "agenda_cancelada" ? "Aceptada · agenda cancelada" : (ESTADO_LABEL[f.estado as Estado] ?? f.estado),
    prestador: f.prestador,
    servicio: f.servicio,
    motivo: f.motivo,
    motivoLabel: MOTIVO_LABEL[f.motivo as Motivo] ?? f.motivo,
    dias: f.dias,
    fechaReprogramacion: f.fechaReprogramacion,
    excepcional: f.excepcional,
    anticipacionHabiles: f.anticipacionHabiles,
    pideConstancia: PIDE_CONSTANCIA.includes(f.motivo as Motivo),
    constanciaRecibida: f.constanciaRecibida,
    respuesta: ["aceptada", "en_central", "agenda_cancelada", "rechazada"].includes(f.estado) ? f.respuesta : "",
    resueltoAt: f.resueltoAt,
    createdAt: f.createdAt,
  };
}

function vistaInterna(f: Fila) {
  return {
    ...f,
    numero: numeroTramite(f.id),
    estadoLabel: ESTADO_LABEL[f.estado as Estado] ?? f.estado,
    motivoLabel: MOTIVO_LABEL[f.motivo as Motivo] ?? f.motivo,
    pideConstancia: PIDE_CONSTANCIA.includes(f.motivo as Motivo),
  };
}

/** Valida los días a cancelar: fecha válida desde hoy, horario desde < hasta, sin repetir. */
function leerDias(v: unknown, hoy: string): { dias: DiaCancelacion[] } | { error: string } {
  if (!Array.isArray(v) || v.length === 0) return { error: "Cargá al menos un día a cancelar." };
  if (v.length > MAX_DIAS) return { error: `Como máximo ${MAX_DIAS} días por solicitud.` };
  const tope = addDaysIso(hoy, 366);
  const out: DiaCancelacion[] = [];
  for (const [i, x] of v.entries()) {
    const o = (x ?? {}) as Record<string, unknown>;
    const fecha = fechaValida(o.fecha);
    const desde = String(o.desde ?? "").slice(0, 5);
    const hasta = String(o.hasta ?? "").slice(0, 5);
    const n = `Día ${i + 1}`;
    if (!fecha) return { error: `${n}: falta la fecha.` };
    if (fecha < hoy) return { error: `${n}: la fecha ya pasó.` };
    if (fecha > tope) return { error: `${n}: la fecha es de dentro de más de un año.` };
    if (!HORA_RE.test(desde) || !HORA_RE.test(hasta)) return { error: `${n}: completá el horario desde y hasta.` };
    if (desde >= hasta) return { error: `${n}: el horario «hasta» tiene que ser posterior a «desde».` };
    if (out.some((d) => d.fecha === fecha && d.desde < hasta && desde < d.hasta)) return { error: `${n}: se superpone con otro horario del mismo día.` };
    out.push({ fecha, desde, hasta });
  }
  out.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.desde.localeCompare(b.desde));
  return { dias: out };
}

// =====================================================================
// Formulario público (QR)
// =====================================================================

/** Datos para armar el formulario: regla de anticipación y servicios ya usados (para sugerir). */
router.get("/publico/cancelaciones/reglas", async (_req, res): Promise<void> => {
  try {
    const hoy = hoyIso();
    const servicios = await db
      .selectDistinct({ s: medCancelacionesTable.servicio })
      .from(medCancelacionesTable)
      .where(eq(medCancelacionesTable.estado, "aceptada"))
      .limit(200);
    res.json({
      hoy,
      anticipacionMinima: ANTICIPACION_MINIMA,
      primerDiaSinExcepcion: await primerDiaSinExcepcion(hoy),
      motivos: MOTIVOS.map((k) => ({ key: k, label: MOTIVO_LABEL[k], pideConstancia: PIDE_CONSTANCIA.includes(k) })),
      servicios: servicios.map((r) => r.s).filter(Boolean).sort((a, b) => a.localeCompare(b, "es")),
    });
  } catch (err) {
    console.error("[cancelaciones reglas]", err);
    res.status(500).json({ message: "No se pudo abrir el formulario." });
  }
});

/** Calcula la anticipación de unas fechas (el formulario avisa antes de enviar si va a ser excepcional). */
router.post("/publico/cancelaciones/anticipacion", limite(120, 10 * 60_000, "Demasiadas consultas. Probá en unos minutos."), async (req, res): Promise<void> => {
  const primer = fechaValida(req.body?.fecha);
  if (!primer) {
    res.status(400).json({ message: "Fecha no válida." });
    return;
  }
  const hoy = hoyIso();
  const habiles = primer < hoy ? 0 : await habilesEntre(hoy, primer);
  res.json({ habiles, excepcional: habiles < ANTICIPACION_MINIMA });
});

router.post("/publico/cancelaciones", limite(8, 60 * 60_000, "Ya se enviaron varias solicitudes desde este equipo. Probá más tarde o comunicate con Dirección Médica."), async (req, res): Promise<void> => {
  try {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const hoy = hoyIso();
    const prestador = limpio(b.prestador, 120);
    const matricula = limpio(b.matricula, 30);
    const dni = soloDigitos(b.dni);
    const servicio = limpio(b.servicio, 120);
    const telefono = limpio(b.telefono, 40);
    const motivo = String(b.motivo ?? "") as Motivo;
    const err = (message: string) => res.status(400).json({ message });

    if (prestador.length < 3) return void err("Completá tu nombre y apellido.");
    if (!matricula) return void err("Completá tu matrícula.");
    if (dni.length < 6 || dni.length > 9) return void err("El DNI tiene que tener entre 6 y 9 números.");
    if (!servicio) return void err("Completá el servicio.");
    if (typeof b.pacientesAgendados !== "boolean") return void err("Indicá si hay pacientes agendados en el período.");
    if (typeof b.hayColega !== "boolean") return void err("Indicá si hay un colega del servicio que pueda atender.");
    const colega = b.hayColega ? limpio(b.colega, 120) : "";
    if (b.hayColega && !colega) return void err("Indicá qué colega puede atender.");
    if (!MOTIVOS.includes(motivo)) return void err("Elegí el motivo.");
    const motivoDetalle = textoLargo(b.motivoDetalle, 1000);
    const leidos = leerDias(b.dias, hoy);
    if ("error" in leidos) return void err(leidos.error);
    const { dias } = leidos;
    const fechaReprogramacion = b.fechaReprogramacion ? fechaValida(b.fechaReprogramacion) : null;
    if (b.fechaReprogramacion && !fechaReprogramacion) return void err("La fecha de reprogramación no es válida.");
    if (b.declaracion !== true) return void err("Tenés que confirmar que los datos son correctos.");

    const anticipacion = await habilesEntre(hoy, dias[0].fecha);
    const excepcional = anticipacion < ANTICIPACION_MINIMA;
    const justificacion = textoLargo(b.justificacion, 2000);
    if (excepcional && justificacion.length < 10)
      return void err(`El pedido se hace con ${anticipacion} día${anticipacion === 1 ? "" : "s"} hábil${anticipacion === 1 ? "" : "es"} de anticipación (menos de ${ANTICIPACION_MINIMA}): explicá el motivo de la urgencia.`);

    const [fila] = await db
      .insert(medCancelacionesTable)
      .values({
        prestador,
        matricula,
        dni,
        servicio,
        telefono,
        pacientesAgendados: b.pacientesAgendados,
        hayColega: b.hayColega,
        colega,
        motivo,
        motivoDetalle,
        dias,
        fechaDesde: dias[0].fecha,
        fechaHasta: dias[dias.length - 1].fecha,
        fechaReprogramacion,
        anticipacionHabiles: anticipacion,
        excepcional,
        justificacion: excepcional ? justificacion : "",
        eventos: [evento(prestador, "creada", excepcional ? `Excepcional: ${anticipacion} días hábiles de anticipación` : undefined)],
      })
      .returning();
    res.status(201).json(vistaPublica(fila));
  } catch (err) {
    console.error("[cancelaciones alta]", err);
    res.status(500).json({ message: "No se pudo enviar la solicitud. Probá de nuevo." });
  }
});

/** Busca el trámite del médico: número + DNI (si no coinciden, el mismo "no encontrado"). */
async function tramiteDe(req: Request): Promise<Fila | null> {
  const id = idDeNumero(req.params.numero);
  const dni = soloDigitos(req.query.dni ?? req.body?.dni);
  if (!id || !dni) return null;
  const [f] = await db.select().from(medCancelacionesTable).where(and(eq(medCancelacionesTable.id, id), eq(medCancelacionesTable.dni, dni))).limit(1);
  return f ?? null;
}

const limiteConsulta = limite(40, 10 * 60_000, "Demasiadas consultas. Probá en unos minutos.");

router.get("/publico/cancelaciones/:numero", limiteConsulta, async (req, res): Promise<void> => {
  try {
    const f = await tramiteDe(req);
    if (!f) {
      res.status(404).json({ message: "No encontramos una solicitud con ese número y DNI." });
      return;
    }
    res.json(vistaPublica(f));
  } catch (err) {
    console.error("[cancelaciones consulta]", err);
    res.status(500).json({ message: "No se pudo consultar la solicitud." });
  }
});

/** El médico puede anular su pedido mientras nadie lo resolvió. */
router.post("/publico/cancelaciones/:numero/anular", limiteConsulta, async (req, res): Promise<void> => {
  try {
    const f = await tramiteDe(req);
    if (!f) {
      res.status(404).json({ message: "No encontramos una solicitud con ese número y DNI." });
      return;
    }
    if (f.estado !== "pendiente" && f.estado !== "en_analisis") {
      res.status(409).json({ message: "La solicitud ya fue resuelta: comunicate con Dirección Médica." });
      return;
    }
    const [act] = await db
      .update(medCancelacionesTable)
      .set({ estado: "anulada", updatedAt: new Date(), eventos: [...f.eventos, evento(f.prestador, "anulada", "La anuló el médico desde el formulario")] })
      .where(eq(medCancelacionesTable.id, f.id))
      .returning();
    res.json(vistaPublica(act));
  } catch (err) {
    console.error("[cancelaciones anular]", err);
    res.status(500).json({ message: "No se pudo anular la solicitud." });
  }
});

// =====================================================================
// Personal: Cancelaciones Médicos (/cancelaciones) y Central de Turnos (/turnos)
// =====================================================================

type Modulo = "cancelaciones" | "turnos";

/** Filtros de lista comunes a los dos lados. */
function condiciones(req: Request, base: SQL[] = []): SQL[] {
  const t = medCancelacionesTable;
  const conds = [...base];
  const estado = String(req.query.estado ?? "");
  if ((ESTADOS as readonly string[]).includes(estado)) conds.push(eq(t.estado, estado));
  else if (estado === "abiertas") conds.push(inArray(t.estado, ["pendiente", "en_analisis"]));
  else if (estado === "trabajo") conds.push(inArray(t.estado, ["pendiente", "en_analisis", "aceptada"]));
  else if (estado === "central") conds.push(inArray(t.estado, ESTADOS_CENTRAL));
  const motivo = String(req.query.motivo ?? "");
  if ((MOTIVOS as readonly string[]).includes(motivo)) conds.push(eq(t.motivo, motivo));
  const servicio = limpio(req.query.servicio, 120);
  if (servicio) conds.push(ilike(t.servicio, servicio));
  const q = limpio(req.query.q, 80);
  if (q) {
    const like = `%${q}%`;
    const id = idDeNumero(q);
    conds.push(or(ilike(t.prestador, like), ilike(t.servicio, like), ilike(t.matricula, like), ilike(t.dni, like), ...(id ? [eq(t.id, id)] : []))!);
  }
  // Período: solicitudes con algún día a cancelar dentro del rango.
  const desde = fechaValida(req.query.desde);
  const hasta = fechaValida(req.query.hasta);
  if (desde) conds.push(gte(t.fechaHasta, desde));
  if (hasta) conds.push(lte(t.fechaDesde, hasta));
  if (req.query.excepcional === "1") conds.push(eq(t.excepcional, true));
  return conds;
}

/** Lista + cantidades por estado. Central de Turnos solo ve lo que le enviaron. */
function listar(modulo: Modulo) {
  return async (req: Request, res: import("express").Response): Promise<void> => {
    try {
      const t = medCancelacionesTable;
      const base = modulo === "turnos" ? [inArray(t.estado, ESTADOS_CENTRAL)] : [];
      const filas = await db
        .select()
        .from(t)
        .where(and(...condiciones(req, base)))
        .orderBy(desc(t.createdAt))
        .limit(1000);
      const cuenta = await db
        .select({ estado: t.estado, n: sql<number>`count(*)::int` })
        .from(t)
        .where(base.length ? and(...base) : undefined)
        .groupBy(t.estado);
      const porEstado = Object.fromEntries(ESTADOS.map((e) => [e, 0])) as Record<Estado, number>;
      for (const c of cuenta) if (c.estado in porEstado) porEstado[c.estado as Estado] = c.n;
      res.json({ filas: filas.map(vistaInterna), porEstado, resumen: await resumenCancelaciones(), anticipacionMinima: ANTICIPACION_MINIMA });
    } catch (err) {
      console.error("[cancelaciones lista]", err);
      res.status(500).json({ message: "No se pudieron listar las solicitudes." });
    }
  };
}

async function buscar(id: unknown): Promise<Fila | null> {
  const n = Number(id);
  if (!Number.isInteger(n)) return null;
  const [f] = await db.select().from(medCancelacionesTable).where(eq(medCancelacionesTable.id, n)).limit(1);
  return f ?? null;
}

/** Central de Turnos solo accede a lo que está (o estuvo y quedó confirmado) en su bandeja. */
const deCentral = (f: Fila) => (ESTADOS_CENTRAL as string[]).includes(f.estado);

function detalle(modulo: Modulo) {
  return async (req: Request, res: import("express").Response): Promise<void> => {
    try {
      const f = await buscar(req.params.id);
      if (!f || (modulo === "turnos" && !deCentral(f))) {
        res.status(404).json({ message: "Solicitud no encontrada." });
        return;
      }
      // Otras solicitudes del mismo médico (mismo DNI o matrícula), para ver si es algo recurrente.
      const t = medCancelacionesTable;
      const otras = await db
        .select()
        .from(t)
        .where(and(ne(t.id, f.id), or(eq(t.dni, f.dni), eq(t.matricula, f.matricula)), ...(modulo === "turnos" ? [inArray(t.estado, ESTADOS_CENTRAL)] : [])))
        .orderBy(desc(t.createdAt))
        .limit(20);
      res.json({ ...vistaInterna(f), otras: otras.map(vistaInterna) });
    } catch (err) {
      console.error("[cancelaciones detalle]", err);
      res.status(500).json({ message: "No se pudo abrir la solicitud." });
    }
  };
}

type Cambio = { error?: [number, string]; set?: Partial<typeof medCancelacionesTable.$inferInsert>; evento?: [string, string?] };

/** Carga la solicitud, aplica el cambio y suma el evento a la línea de tiempo. */
function cambiar(modulo: Modulo, fn: (f: Fila, req: Request) => Cambio): RequestHandler {
  return async (req, res): Promise<void> => {
    try {
      const f = await buscar(req.params.id);
      if (!f || (modulo === "turnos" && !deCentral(f))) {
        res.status(404).json({ message: "Solicitud no encontrada." });
        return;
      }
      const r = fn(f, req);
      if (r.error) {
        res.status(r.error[0]).json({ message: r.error[1] });
        return;
      }
      const quien = req.authUser!.name || req.authUser!.username;
      const [act] = await db
        .update(medCancelacionesTable)
        .set({ ...r.set, updatedAt: new Date(), eventos: r.evento ? [...f.eventos, evento(quien, ...r.evento)] : f.eventos })
        .where(eq(medCancelacionesTable.id, f.id))
        .returning();
      res.json(vistaInterna(act));
    } catch (err) {
      console.error("[cancelaciones cambio]", err);
      res.status(500).json({ message: "No se pudo guardar el cambio." });
    }
  };
}

const ABIERTA = (f: Fila) => f.estado === "pendiente" || f.estado === "en_analisis";
const quienEs = (req: Request) => req.authUser!.name || req.authUser!.username;
const SIN_RESOLUCION = { respuesta: "", resueltoPorId: null, resueltoPor: "", resueltoAt: null } as const;
const SIN_ENVIO = { enviadaAt: null, enviadaPorId: null, enviadaPor: "", notaEnvio: "" } as const;

// ----- Cancelaciones Médicos: quien recibe los pedidos -----

router.use("/cancelaciones", requireAuth, requireModuleAccess("cancelaciones", { porRuta: true }));
router.get("/cancelaciones", listar("cancelaciones"));
router.get("/cancelaciones/:id", detalle("cancelaciones"));

/** Paso 2: alguien la abrió para analizarla (así el resto sabe que ya la están viendo). */
router.post(
  "/cancelaciones/:id/analisis",
  requireAccion("cancelaciones", "resolver"),
  cambiar("cancelaciones", (f) => (f.estado !== "pendiente" ? { error: [409, "Solo una solicitud nueva pasa a análisis."] } : { set: { estado: "en_analisis" }, evento: ["en_analisis", "Recibida por Dirección Médica"] })),
);

/** Paso 3: decisión. Aceptada todavía no llega a Central: falta enviarla (paso 4). Rechazada cierra (la ve el médico). */
router.post(
  "/cancelaciones/:id/resolver",
  requireAccion("cancelaciones", "resolver"),
  cambiar("cancelaciones", (f, req) => {
    const decision = String(req.body?.decision ?? "");
    const respuesta = textoLargo(req.body?.respuesta, 1500);
    if (decision !== "aceptada" && decision !== "rechazada") return { error: [400, "Elegí aceptar o rechazar."] };
    if (!ABIERTA(f)) return { error: [409, "La solicitud ya tiene una decisión. Reabrila para cambiarla."] };
    if (decision === "rechazada" && respuesta.length < 3) return { error: [400, "Indicá el motivo del rechazo: lo ve el médico."] };
    return {
      set: { estado: decision, respuesta, resueltoPorId: req.authUser!.id, resueltoPor: quienEs(req), resueltoAt: new Date() },
      evento: [decision, respuesta || undefined],
    };
  }),
);

/** Paso 4: se envía a Central de Turnos con una nota interna (no la ve el médico). */
router.post(
  "/cancelaciones/:id/enviar",
  requireAccion("cancelaciones", "enviar"),
  cambiar("cancelaciones", (f, req) => {
    if (f.estado === "en_central" || f.estado === "agenda_cancelada") return { error: [409, "Ya está en Central de Turnos."] };
    if (f.estado !== "aceptada") return { error: [409, "Primero hay que aceptar la solicitud."] };
    const nota = textoLargo(req.body?.nota, 1500);
    return { set: { estado: "en_central", enviadaAt: new Date(), enviadaPorId: req.authUser!.id, enviadaPor: quienEs(req), notaEnvio: nota }, evento: ["enviada", nota || undefined] };
  }),
);

/** Volver a análisis: una aceptada (sin enviar), una rechazada o una que está en Central y todavía no se canceló. */
router.post(
  "/cancelaciones/:id/reabrir",
  requireAccion("cancelaciones", "resolver"),
  cambiar("cancelaciones", (f, req) => {
    if (f.estado === "agenda_cancelada") return { error: [409, "Central de Turnos ya canceló la agenda: primero tiene que deshacerlo Central."] };
    if (!["aceptada", "rechazada", "en_central"].includes(f.estado)) return { error: [409, "Solo se reabre una solicitud aceptada, rechazada o en Central."] };
    if (f.estado === "en_central" && !can(req.authUser, "cancelaciones", "enviar")) return { error: [403, "Retirarla de Central requiere el permiso de enviar a Central de Turnos."] };
    const motivo = limpio(req.body?.motivo, 300);
    return { set: { estado: "en_analisis", ...SIN_RESOLUCION, ...SIN_ENVIO }, evento: [f.estado === "en_central" ? "retirada" : "reabierta", motivo || undefined] };
  }),
);

/** Constancia presentada en Dirección Médica. */
router.patch(
  "/cancelaciones/:id/seguimiento",
  requireAccion("cancelaciones", "resolver"),
  cambiar("cancelaciones", (_f, req) => {
    const b = req.body ?? {};
    if (typeof b.constanciaRecibida === "boolean") return { set: { constanciaRecibida: b.constanciaRecibida }, evento: [b.constanciaRecibida ? "constancia" : "constancia_quitada"] };
    return { error: [400, "Nada para cambiar."] };
  }),
);

const nota = (f: Fila, req: Request): Cambio => {
  const texto = textoLargo(req.body?.texto, 1000);
  return texto ? { evento: ["nota", texto] } : { error: [400, "Escribí la nota."] };
};

/** Nota interna entre el personal (no la ve el médico). */
router.post("/cancelaciones/:id/nota", requireAccion("cancelaciones", "resolver"), cambiar("cancelaciones", nota));

router.delete("/cancelaciones/:id", requireAccion("cancelaciones", "eliminar"), async (req, res): Promise<void> => {
  try {
    const id = Number(req.params.id);
    const borradas = Number.isInteger(id)
      ? await db.delete(medCancelacionesTable).where(eq(medCancelacionesTable.id, id)).returning({ id: medCancelacionesTable.id, prestador: medCancelacionesTable.prestador, estado: medCancelacionesTable.estado })
      : [];
    if (!borradas.length) {
      res.status(404).json({ message: "Solicitud no encontrada." });
      return;
    }
    // Se borra del todo (mal cargada / duplicada); queda constancia en el log del servidor.
    const b = borradas[0];
    console.info(`[cancelaciones] ${numeroTramite(b.id)} (${b.prestador}, ${b.estado}) eliminada por ${req.authUser!.username}${req.query.motivo ? `: ${limpio(req.query.motivo, 200)}` : ""}`);
    res.status(204).end();
  } catch (err) {
    console.error("[cancelaciones baja]", err);
    res.status(500).json({ message: "No se pudo eliminar la solicitud." });
  }
});

// ----- Central de Turnos -----

router.use("/turnos", requireAuth, requireModuleAccess("turnos", { porRuta: true }));
router.get("/turnos", listar("turnos"));
router.get("/turnos/:id", detalle("turnos"));

/** Central canceló la agenda en el sistema de agendas y lo confirma. */
router.post(
  "/turnos/:id/confirmar",
  requireAccion("turnos", "cancelar"),
  cambiar("turnos", (f, req) => {
    if (f.estado === "agenda_cancelada") return { error: [409, "La agenda ya figura como cancelada."] };
    const nota = textoLargo(req.body?.nota, 1000);
    return {
      set: { estado: "agenda_cancelada", agendaCanceladaAt: new Date(), agendaCanceladaPorId: req.authUser!.id, agendaCanceladaPor: quienEs(req), centralNota: nota },
      evento: ["agenda_cancelada", nota || undefined],
    };
  }),
);

/** Deshacer una confirmación (se marcó por error): vuelve a «por cancelar». */
router.post(
  "/turnos/:id/deshacer",
  requireAccion("turnos", "cancelar"),
  cambiar("turnos", (f, req) => {
    if (f.estado !== "agenda_cancelada") return { error: [409, "La agenda no figura como cancelada."] };
    const motivo = limpio(req.body?.motivo, 300);
    if (motivo.length < 3) return { error: [400, "Indicá por qué se deshace (queda en el historial)."] };
    return { set: { estado: "en_central", agendaCanceladaAt: null, agendaCanceladaPorId: null, agendaCanceladaPor: "", centralNota: "" }, evento: ["agenda_restituida", motivo] };
  }),
);

/** No se puede cancelar (fechas o datos que no cierran): vuelve a Cancelaciones Médicos con el motivo. */
router.post(
  "/turnos/:id/devolver",
  requireAccion("turnos", "devolver"),
  cambiar("turnos", (f, req) => {
    if (f.estado !== "en_central") return { error: [409, "Solo se devuelve una agenda que está por cancelar."] };
    const motivo = textoLargo(req.body?.motivo, 500);
    if (motivo.length < 3) return { error: [400, "Indicá por qué se devuelve: lo ve quien la envió."] };
    return { set: { estado: "en_analisis", ...SIN_RESOLUCION, ...SIN_ENVIO }, evento: ["devuelta", motivo] };
  }),
);

router.post("/turnos/:id/nota", requireAccion("turnos", "cancelar"), cambiar("turnos", nota));

export default router;
