import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, CalendarCheck2, Check, Clock3, Printer, RotateCcw, Send, Trash2, Undo2 } from "lucide-react";
import { avisar } from "@/components/feedback";
import { useApariencia } from "@/pages/shared/apariencia";
import { Modal, S } from "../administracion/ui";
import { ACCION_EVENTO, ANTICIPACION, ESTADO_META, MOTIVOS, api, fechaAr, fechaHora, fechaLarga, resumenDias, type Solicitud } from "./api";
import { NotaEnvio, PanelCentral, PanelDeshacer } from "./Central";
import { AnticipacionPill, EstadoPill, UrgenciaPill, type Puede } from "./compartido";
import { accionSolicitud, devueltaPorCentral, eliminarSolicitud, PanelDecision, PanelEnvio } from "./Decision";

// Detalle de una solicitud. Lo abren los dos lados con su propio modo:
//  - "recepcion" (Cancelaciones Médicos): analizar, aceptar / rechazar, enviar a Central, constancia, eliminar.
//  - "central" (Central de Turnos): confirmar la agenda cancelada, deshacer o devolver.

export type Modo = "recepcion" | "central";

const PASOS = ["Recibida", "En análisis", "Decisión", "Enviada a Central", "Agenda cancelada"];
const INDICE: Record<string, number> = { pendiente: 0, en_analisis: 1, aceptada: 2, en_central: 3, agenda_cancelada: 5 };

/** Los cinco pasos del circuito, marcando por dónde va. */
export function Progreso({ s }: { s: Solicitud }) {
  if (s.estado === "rechazada" || s.estado === "anulada") return null;
  const actual = INDICE[s.estado] ?? 0;
  return (
    <ol className="can-progreso" aria-label="Avance de la solicitud">
      {PASOS.map((p, i) => (
        <li key={p} className={i < actual ? "hecho" : i === actual ? "actual" : ""}>
          <span>{i < actual ? <Check size={12} /> : i + 1}</span>
          {p}
        </li>
      ))}
    </ol>
  );
}

function Dato({ label, children, full }: { label: string; children: ReactNode; full?: boolean }) {
  return (
    <div style={{ gridColumn: full ? "1 / -1" : undefined, minWidth: 0 }}>
      <div style={S.label}>{label}</div>
      <div style={{ marginTop: 3, fontSize: 14, overflowWrap: "anywhere" }}>{children}</div>
    </div>
  );
}

function Caja({ paso, titulo, children, tono }: { paso?: string; titulo: ReactNode; children?: ReactNode; tono?: string }) {
  return (
    <div className={`can-paso${tono ? ` ${tono}` : ""}`}>
      <div className="can-paso-tit">{paso && <span className="can-paso-n">{paso}</span>}{titulo}</div>
      {children}
    </div>
  );
}

/** Recuadro con lo que falta, quién lo hace y los botones de ese paso. */
function ProximoPaso({ s, modo, puede, onHecho }: { s: Solicitud; modo: Modo; puede: Puede; onHecho: (s: Solicitud) => void }) {
  const [retirar, setRetirar] = useState<string | null>(null);
  const devuelta = devueltaPorCentral(s);

  if (modo === "central") {
    if (s.estado === "en_central")
      return (
        <Caja paso="Tu paso" titulo={<>Cancelá la agenda en el sistema de agendas y <strong>confirmalo</strong></>}>
          <NotaEnvio s={s} />
          {puede.cancelar || puede.devolver ? <PanelCentral s={s} onHecho={onHecho} alineado="start" confirmar={puede.cancelar} devolver={puede.devolver} /> : <div style={S.small}>Tu permiso es solo para ver.</div>}
        </Caja>
      );
    return (
      <Caja titulo={<><CalendarCheck2 size={15} /> Agenda cancelada · confirmada por {s.agendaCanceladaPor} el {fechaHora(s.agendaCanceladaAt)}</>} tono="listo">
        {s.centralNota && <div style={{ fontSize: 13.5, whiteSpace: "pre-wrap" }}>{s.centralNota}</div>}
        {puede.cancelar && <PanelDeshacer s={s} onHecho={onHecho} />}
      </Caja>
    );
  }

  // Cancelaciones Médicos
  switch (s.estado) {
    case "pendiente":
    case "en_analisis":
      return (
        <Caja paso="Paso 3" titulo={<>Analizá el pedido y <strong>decidí: aceptar o rechazar</strong></>}>
          {devuelta && (
            <div className="can-aviso devuelta" style={{ margin: 0 }}>
              <Undo2 size={16} style={{ flex: "0 0 auto" }} />
              <div><strong>Central de Turnos la devolvió:</strong> {devuelta}</div>
            </div>
          )}
          {puede.resolver ? <PanelDecision s={s} onHecho={onHecho} alineado="start" /> : <div style={S.small}>Tu permiso es solo para ver.</div>}
        </Caja>
      );
    case "aceptada":
      return (
        <Caja paso="Paso 4" titulo={<>Aceptada por {s.resueltoPor}: <strong>enviala a Central de Turnos</strong></>}>
          {puede.resolver ? (
            <>
              {puede.enviar ? <PanelEnvio s={s} onHecho={onHecho} abierto /> : <div style={S.small}>Enviarla a Central lo hace quien tiene ese permiso.</div>}
              <button type="button" className="btn btn-quiet" style={{ alignSelf: "flex-start", fontSize: 12.5 }} onClick={async () => { const r = await accionSolicitud("/api/cancelaciones", s.id, "/reabrir", {}, "Volvió a análisis."); if (r) onHecho(r); }}>
                <RotateCcw size={14} /> Cambiar la decisión (volver a análisis)
              </button>
            </>
          ) : (
            <div style={S.small}>Tu permiso es solo para ver.</div>
          )}
        </Caja>
      );
    case "en_central":
      return (
        <Caja paso="Paso 5" titulo={<><Clock3 size={15} /> En Central de Turnos: <strong>esperando que confirmen la cancelación</strong></>} tono="espera">
          <NotaEnvio s={s} />
          <UrgenciaPill desde={s.fechaDesde} hasta={s.fechaHasta} />
          {puede.enviar &&
            (retirar === null ? (
              <button type="button" className="btn btn-quiet" style={{ alignSelf: "flex-start", fontSize: 12.5 }} onClick={() => setRetirar("")}>
                <RotateCcw size={14} /> Retirarla de Central (volver a análisis)
              </button>
            ) : (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <input value={retirar} onChange={(e) => setRetirar(e.target.value)} placeholder="¿Por qué se retira? (opcional)" maxLength={300} style={{ flex: "1 1 220px" }} autoFocus aria-label="Motivo" />
                <button type="button" className="btn btn-quiet" onClick={() => setRetirar(null)}>Volver</button>
                <button type="button" className="btn btn-danger" onClick={async () => { const r = await accionSolicitud("/api/cancelaciones", s.id, "/reabrir", { motivo: retirar }, "Retirada de Central de Turnos: volvió a análisis."); if (r) { setRetirar(null); onHecho(r); } }}>
                  Retirar
                </button>
              </div>
            ))}
        </Caja>
      );
    case "agenda_cancelada":
      return (
        <Caja titulo={<><CalendarCheck2 size={15} /> Listo: Central de Turnos confirmó que la agenda quedó cancelada</>} tono="listo">
          <div style={{ fontSize: 13.5 }}>
            {s.agendaCanceladaPor} · {fechaHora(s.agendaCanceladaAt)}
            {s.centralNota && <div style={{ marginTop: 4, whiteSpace: "pre-wrap" }}>{s.centralNota}</div>}
          </div>
        </Caja>
      );
    case "rechazada":
      return (
        <Caja titulo={<>Cerrada · <strong>rechazada</strong>{s.resueltoPor ? ` por ${s.resueltoPor}` : ""}</>} tono="cerrada">
          {puede.resolver && (
            <button type="button" className="btn btn-quiet" style={{ alignSelf: "flex-start" }} onClick={async () => { const r = await accionSolicitud("/api/cancelaciones", s.id, "/reabrir", {}, "Solicitud reabierta."); if (r) onHecho(r); }}>
              <RotateCcw size={15} /> Reabrir
            </button>
          )}
        </Caja>
      );
    default:
      return <Caja titulo="Cerrada · el médico la anuló" tono="cerrada" />;
  }
}

export function DetalleModal({ id, modo, puede, onClose, onCambio, onAbrir }: { id: number; modo: Modo; puede: Puede; onClose: () => void; onCambio: () => void; onAbrir: (id: number) => void }) {
  const base = modo === "central" ? "/api/turnos" : "/api/cancelaciones";
  const [s, setS] = useState<Solicitud | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nota, setNota] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const { apariencia } = useApariencia();
  const tomada = useRef<number | null>(null);

  const actualizar = useCallback(
    (r: Solicitud) => {
      setS((prev) => ({ ...r, otras: prev?.otras }));
      onCambio();
    },
    [onCambio],
  );

  useEffect(() => {
    setS(null);
    setError(null);
    api<Solicitud>(`${base}/${id}`)
      .then(setS)
      .catch((e: Error) => setError(e.message));
  }, [id, base]);

  // Abrir una nueva = empezar a analizarla: el resto ve que ya alguien la tiene. (Espera a saber los permisos.)
  const pendiente = s?.estado === "pendiente" ? s.id : null;
  useEffect(() => {
    if (modo !== "recepcion" || !puede.resolver || pendiente == null || tomada.current === pendiente) return;
    tomada.current = pendiente;
    api<Solicitud>(`/api/cancelaciones/${pendiente}/analisis`, { method: "POST", body: {} })
      .then(actualizar)
      .catch(() => undefined);
  }, [modo, puede.resolver, pendiente, actualizar]);

  const constancia = async (v: boolean) => {
    if (!s) return;
    setOcupado(true);
    try {
      actualizar(await api<Solicitud>(`/api/cancelaciones/${s.id}/seguimiento`, { method: "PATCH", body: { constanciaRecibida: v } }));
    } catch (err) {
      avisar((err as Error).message, "error");
    } finally {
      setOcupado(false);
    }
  };

  const agregarNota = async () => {
    if (!s) return;
    setOcupado(true);
    const r = await accionSolicitud(base, s.id, "/nota", { texto: nota });
    setOcupado(false);
    if (r) {
      setNota("");
      actualizar(r);
    }
  };

  const eliminar = async () => {
    if (s && (await eliminarSolicitud(s))) {
      onCambio();
      onClose();
    }
  };

  const puedeNota = modo === "central" ? puede.cancelar : puede.resolver;
  const motivoMeta = s ? MOTIVOS.find((m) => m.key === s.motivo) : undefined;

  return (
    <Modal
      titulo={s ? `Solicitud ${s.numero} · ${s.prestador}` : "Solicitud"}
      onClose={onClose}
      ancho={840}
      pie={
        s && (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", width: "100%", alignItems: "center" }}>
            {modo === "recepcion" && puede.eliminar && (
              <button type="button" className="btn btn-quiet" onClick={() => void eliminar()} style={{ color: "#b91c1c" }} title="Sacarla del sistema (mal cargada o duplicada)">
                <Trash2 size={15} /> Eliminar
              </button>
            )}
            <button type="button" className="btn btn-quiet" onClick={() => imprimirPlanilla(s, apariencia.nombre, apariencia.logo)}>
              <Printer size={15} /> Imprimir planilla
            </button>
            <span style={{ flex: 1 }} />
            <button type="button" className="btn btn-quiet" onClick={onClose}>Cerrar</button>
          </div>
        )
      }
    >
      {!s && !error && <div className="skeleton" style={{ height: 240 }} />}
      {error && <div className="form-error" style={{ marginBottom: 12 }}>{error}</div>}
      {s && (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <EstadoPill estado={s.estado} />
            <AnticipacionPill s={s} />
            <UrgenciaPill desde={s.fechaDesde} hasta={s.fechaHasta} />
            <span style={S.small}>Recibida el {fechaHora(s.createdAt)}</span>
          </div>

          <Progreso s={s} />
          <ProximoPaso s={s} modo={modo} puede={puede} onHecho={actualizar} />

          {s.respuesta && (
            <div style={{ fontSize: 13, padding: "8px 12px", borderRadius: 10, background: "hsl(var(--muted))" }}>
              <strong>{s.estado === "rechazada" ? "Motivo del rechazo (lo ve el médico)" : "Mensaje al médico"}:</strong> {s.respuesta}
            </div>
          )}

          {s.excepcional && (
            <div className="can-aviso excepcional" style={{ margin: 0 }}>
              <AlertTriangle size={18} style={{ flex: "0 0 auto" }} />
              <div>
                <strong>Pedido excepcional:</strong> {s.anticipacionHabiles} día{s.anticipacionHabiles === 1 ? "" : "s"} hábil{s.anticipacionHabiles === 1 ? "" : "es"} de anticipación (mínimo {ANTICIPACION}).
                <div style={{ marginTop: 4, whiteSpace: "pre-wrap" }}>{s.justificacion}</div>
              </div>
            </div>
          )}

          <section>
            <h3 className="can-h3">Prestador</h3>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 12 }}>
              <Dato label="Nombre y apellido">{s.prestador}</Dato>
              <Dato label="Servicio">{s.servicio}</Dato>
              <Dato label="Matrícula">{s.matricula}</Dato>
              <Dato label="DNI">{s.dni}</Dato>
              <Dato label="Teléfono">{s.telefono || <span style={S.small}>—</span>}</Dato>
            </div>
          </section>

          <section>
            <h3 className="can-h3">Agenda a cancelar · {resumenDias(s.dias)}</h3>
            <div style={{ border: "1px solid hsl(var(--border))", borderRadius: 10, overflow: "hidden" }}>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr>
                    <th style={S.th}>Fecha</th>
                    <th style={S.th}>Desde</th>
                    <th style={S.th}>Hasta</th>
                  </tr>
                </thead>
                <tbody>
                  {s.dias.map((d, i) => (
                    <tr key={i}>
                      <td style={{ ...S.td, textTransform: "capitalize" }}>{fechaLarga(d.fecha)} <span style={S.small}>{fechaAr(d.fecha)}</span></td>
                      <td style={S.td}>{d.desde}</td>
                      <td style={S.td}>{d.hasta}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {s.fechaReprogramacion && <div style={{ marginTop: 8, fontSize: 13 }}><strong>Fecha de reprogramación:</strong> {fechaAr(s.fechaReprogramacion)}</div>}
          </section>

          <section>
            <h3 className="can-h3">Pedido</h3>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 12 }}>
              <Dato label="¿Pacientes agendados en el período?">{s.pacientesAgendados ? "Sí" : "No"}</Dato>
              <Dato label="¿Colega del servicio que pueda atender?">{s.hayColega ? `Sí — ${s.colega}` : "No"}</Dato>
              <Dato label="Motivo">{s.motivoLabel}</Dato>
              {s.motivoDetalle && <Dato label="Detalle del motivo" full><span style={{ whiteSpace: "pre-wrap" }}>{s.motivoDetalle}</span></Dato>}
              {s.pideConstancia && (
                <Dato label="Constancia" full>
                  {modo === "recepcion" ? (
                    <label style={{ display: "inline-flex", gap: 8, alignItems: "center" }}>
                      <input type="checkbox" checked={s.constanciaRecibida} disabled={!puede.resolver || ocupado} onChange={(e) => void constancia(e.target.checked)} />
                      Se recibió {motivoMeta?.constancia ?? "la constancia"} en Dirección Médica
                    </label>
                  ) : s.constanciaRecibida ? "Recibida en Dirección Médica" : "Todavía no se recibió"}
                </Dato>
              )}
            </div>
          </section>

          <section>
            <h3 className="can-h3">Historial y notas internas</h3>
            <ol className="can-tl">
              {s.eventos.map((e, i) => (
                <li key={i} className={`ev-${e.accion}`}>
                  <span className="can-tl-dot" aria-hidden="true" />
                  <div>
                    <strong>{e.quien}</strong> · {ACCION_EVENTO[e.accion] ?? e.accion}
                    <span style={{ ...S.small, marginLeft: 6 }}>{fechaHora(e.at)}</span>
                    {e.detalle && <div className={e.accion === "nota" || e.accion === "enviada" ? "can-tl-nota" : ""} style={{ fontSize: 13, whiteSpace: "pre-wrap", marginTop: 2 }}>{e.detalle}</div>}
                  </div>
                </li>
              ))}
            </ol>
            {puedeNota && (
              <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                <input value={nota} onChange={(e) => setNota(e.target.value)} onKeyDown={(e) => e.key === "Enter" && nota.trim() && void agregarNota()} placeholder="Nota interna para el personal (no la ve el médico)" maxLength={1000} style={{ flex: 1 }} aria-label="Nota interna" />
                <button type="button" className="btn btn-quiet" disabled={!nota.trim() || ocupado} onClick={() => void agregarNota()}>
                  <Send size={14} /> Agregar
                </button>
              </div>
            )}
          </section>

          {s.otras && s.otras.length > 0 && (
            <section>
              <h3 className="can-h3">Otras solicitudes de {s.prestador} ({s.otras.length})</h3>
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                {s.otras.map((o) => (
                  <button key={o.id} type="button" className="can-otra" onClick={() => onAbrir(o.id)}>
                    <span style={{ fontFamily: "ui-monospace, monospace", fontWeight: 700 }}>{o.numero}</span>
                    <span>{resumenDias(o.dias)}</span>
                    <span style={S.small}>{o.motivoLabel}</span>
                    <span style={{ marginLeft: "auto" }}><EstadoPill estado={o.estado} /></span>
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------------------------------------

export function escapar(v: string): string {
  return v.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/** La planilla en papel, completa con los datos de la solicitud (para archivo o para firmar). */
export function imprimirPlanilla(s: Solicitud, nombre: string, logo?: string | null) {
  const w = window.open("", "_blank");
  if (!w) return avisar("El navegador bloqueó la ventana de impresión.", "error");
  const marca = (v: boolean) => `<span class="box">${v ? "X" : "&nbsp;"}</span>`;
  const filas = s.dias.map((d) => `<tr><td>${fechaAr(d.fecha)}</td><td>${d.desde}</td><td>${d.hasta}</td></tr>`).join("");
  w.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${s.numero} · Planilla de reprogramación</title>
<style>
  @page { size: A4; margin: 14mm; }
  body { font-family: system-ui, -apple-system, "Segoe UI", sans-serif; color: #111; font-size: 13px; margin: 0; }
  header { display: flex; align-items: center; gap: 12px; border-bottom: 2px solid #111; padding-bottom: 8px; }
  header img { max-height: 48px; max-width: 160px; }
  h1 { font-size: 17px; margin: 0; }
  h2 { font-size: 13px; text-transform: uppercase; letter-spacing: .04em; background: #eee; padding: 5px 8px; margin: 14px 0 6px; }
  .meta { margin-left: auto; text-align: right; font-size: 12px; }
  .fila { display: flex; gap: 18px; flex-wrap: wrap; margin: 5px 0; }
  .l { color: #555; }
  .box { display: inline-block; width: 14px; height: 14px; border: 1px solid #111; text-align: center; line-height: 14px; font-size: 11px; font-weight: 700; margin-right: 4px; vertical-align: middle; }
  table { width: 100%; border-collapse: collapse; margin-top: 4px; }
  th, td { border: 1px solid #555; padding: 4px 8px; text-align: left; }
  th { background: #f3f3f3; font-size: 12px; }
  .firmas { display: flex; gap: 40px; margin-top: 46px; }
  .firmas div { flex: 1; border-top: 1px solid #111; text-align: center; padding-top: 4px; font-size: 12px; }
  .exc { border: 1px solid #b45309; background: #fff7ed; padding: 6px 8px; margin-top: 6px; }
  .pie { margin-top: 18px; font-size: 11px; color: #555; }
</style></head><body>
<header>${logo ? `<img src="${logo}" alt="">` : ""}<div><h1>Planilla de reprogramación de agenda de consultorio</h1><div>1) Pedido de cancelación · ${escapar(nombre)}</div></div>
<div class="meta"><strong>${s.numero}</strong><br>Recibida el ${fechaHora(s.createdAt)}<br>Estado: ${ESTADO_META[s.estado].label}</div></header>
<h2>Datos del prestador y servicio</h2>
<div class="fila"><span><span class="l">Nombre y apellido del prestador:</span> <strong>${escapar(s.prestador)}</strong></span><span><span class="l">Servicio:</span> <strong>${escapar(s.servicio)}</strong></span></div>
<div class="fila"><span><span class="l">Matrícula:</span> ${escapar(s.matricula)}</span><span><span class="l">DNI:</span> ${escapar(s.dni)}</span>${s.telefono ? `<span><span class="l">Teléfono:</span> ${escapar(s.telefono)}</span>` : ""}</div>
<h2>Pedido</h2>
<div class="fila">¿El pedido se realiza con 15 días hábiles de anticipación? &nbsp; ${marca(!s.excepcional)} Sí ${marca(s.excepcional)} No <span class="l">(${s.anticipacionHabiles} días hábiles)</span></div>
${s.excepcional ? `<div class="exc"><strong>Motivo de la urgencia:</strong> ${escapar(s.justificacion)}</div>` : ""}
<div class="fila">¿Existen pacientes agendados en el período solicitado? &nbsp; ${marca(s.pacientesAgendados)} Sí ${marca(!s.pacientesAgendados)} No</div>
<div class="fila">¿Existe un colega del Servicio que pueda atender? &nbsp; ${marca(s.hayColega)} Sí ${s.hayColega ? `¿Quién? <strong>${escapar(s.colega)}</strong>` : ""} ${marca(!s.hayColega)} No</div>
<h2>Motivo de reprogramación</h2>
<div class="fila">${MOTIVOS.map((m) => `<span>${marca(s.motivo === m.key)} ${m.label}</span>`).join("")}</div>
${s.motivoDetalle ? `<div class="fila"><span class="l">Detalle:</span> ${escapar(s.motivoDetalle)}</div>` : ""}
${s.pideConstancia ? `<div class="fila">${marca(s.constanciaRecibida)} Constancia recibida en Dirección Médica</div>` : ""}
<h2>Días a cancelar</h2>
<table><thead><tr><th>Fecha</th><th>Horario desde</th><th>Hasta</th></tr></thead><tbody>${filas}</tbody></table>
<div class="fila" style="margin-top:8px"><span class="l">Fecha de reprogramación:</span> ${s.fechaReprogramacion ? fechaAr(s.fechaReprogramacion) : "—"}</div>
<h2>Resolución de Dirección Médica</h2>
<div class="fila">${marca(["aceptada", "en_central", "agenda_cancelada"].includes(s.estado))} Aceptada ${marca(s.estado === "rechazada")} Rechazada ${s.resueltoAt ? `<span class="l">por ${escapar(s.resueltoPor)} el ${fechaHora(s.resueltoAt)}</span>` : ""}</div>
${s.respuesta ? `<div class="fila"><span class="l">Respuesta:</span> ${escapar(s.respuesta)}</div>` : ""}
<h2>Central de Turnos</h2>
<div class="fila">${marca(Boolean(s.enviadaAt))} Enviada a Central de Turnos ${s.enviadaAt ? `<span class="l">por ${escapar(s.enviadaPor)} el ${fechaHora(s.enviadaAt)}</span>` : ""}</div>
${s.notaEnvio ? `<div class="fila"><span class="l">Nota para Central:</span> ${escapar(s.notaEnvio)}</div>` : ""}
<div class="fila">${marca(s.estado === "agenda_cancelada")} Agenda cancelada en el sistema de turnos ${s.agendaCanceladaAt ? `<span class="l">por ${escapar(s.agendaCanceladaPor)} el ${fechaHora(s.agendaCanceladaAt)}</span>` : ""}</div>
${s.centralNota ? `<div class="fila"><span class="l">Observación:</span> ${escapar(s.centralNota)}</div>` : ""}
<div class="firmas"><div>Firma y sello del solicitante</div><div>Firma y sello del Responsable del Servicio</div></div>
<div class="pie">Solicitud enviada por el médico desde el formulario digital (QR), con declaración de que los datos son correctos.</div>
<script>window.onload = () => { window.print(); }</script>
</body></html>`);
  w.document.close();
}
