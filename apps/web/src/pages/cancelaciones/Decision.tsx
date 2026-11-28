import { useState } from "react";
import { AlertTriangle, CheckCircle2, FolderOpen, Phone, Send, Trash2, Undo2, UserRound, XCircle } from "lucide-react";
import { avisar, confirmar } from "@/components/feedback";
import { S } from "../administracion/ui";
import { ANTICIPACION, MOTIVOS, api, fechaAr, fechaHora, fechaLarga, resumenDias, type Solicitud } from "./api";
import { AnticipacionPill, EstadoPill, UrgenciaPill, type Puede } from "./compartido";

// Cancelaciones Médicos (quien recibe los pedidos): analizar → aceptar o rechazar → enviar a Central de Turnos con una
// nota interna. Lo usan las tarjetas de la bandeja y el detalle, para que sean los mismos botones en los dos lados.

/** Si Central de Turnos la devolvió (y desde entonces nadie la volvió a decidir), el motivo. */
export function devueltaPorCentral(s: Solicitud): string | null {
  for (let i = s.eventos.length - 1; i >= 0; i--) {
    const e = s.eventos[i];
    if (e.accion === "devuelta") return e.detalle || "Sin motivo";
    if (["aceptada", "rechazada", "reabierta", "enviada"].includes(e.accion)) return null;
  }
  return null;
}

/** Borra la solicitud del sistema (mal cargada, duplicada). Pide confirmación. Devuelve true si se borró. */
export async function eliminarSolicitud(s: Solicitud): Promise<boolean> {
  const ok = await confirmar({
    titulo: `¿Eliminar la solicitud ${s.numero} de ${s.prestador}?`,
    mensaje: "Se saca del sistema con todo su historial (por ejemplo, si fue mal cargada o está duplicada). El médico ya no la va a poder consultar. No se puede deshacer.",
    accion: "Eliminar",
    peligro: true,
  });
  if (!ok) return false;
  try {
    await api(`/api/cancelaciones/${s.id}`, { method: "DELETE" });
    avisar(`Solicitud ${s.numero} eliminada del sistema.`);
    return true;
  } catch (err) {
    avisar((err as Error).message, "error");
    return false;
  }
}

/** POST a una acción de la solicitud con aviso; devuelve la solicitud actualizada o null si falló. */
export async function accionSolicitud(base: string, id: number, url: string, body: unknown, ok?: string): Promise<Solicitud | null> {
  try {
    const r = await api<Solicitud>(`${base}/${id}${url}`, { method: "POST", body });
    if (ok) avisar(ok);
    return r;
  } catch (err) {
    avisar((err as Error).message, "error");
    return null;
  }
}

/** Paso 3: aceptar o rechazar. */
export function PanelDecision({ s, onHecho, alineado = "end" }: { s: Solicitud; onHecho: (s: Solicitud) => void; alineado?: "start" | "end" }) {
  const [decidir, setDecidir] = useState<"aceptada" | "rechazada" | null>(null);
  const [respuesta, setRespuesta] = useState("");
  const [ocupado, setOcupado] = useState(false);

  const resolver = async () => {
    setOcupado(true);
    const acepta = decidir === "aceptada";
    const r = await accionSolicitud("/api/cancelaciones", s.id, "/resolver", { decision: decidir, respuesta }, acepta ? `${s.numero} aceptada. Ahora enviala a Central de Turnos.` : `${s.numero} rechazada: el médico ve el motivo.`);
    setOcupado(false);
    if (r) {
      setDecidir(null);
      setRespuesta("");
      onHecho(r);
    }
  };

  if (decidir) {
    const acepta = decidir === "aceptada";
    return (
      <div className={`can-decidir ${acepta ? "acepta" : "rechaza"}`}>
        <strong>{acepta ? "Aceptar la solicitud" : "Rechazar la solicitud"}</strong>
        <span style={S.small}>{acepta ? "Después la enviás a Central de Turnos con una nota interna." : "La solicitud se cierra y el médico ve el motivo al consultar su trámite."}</span>
        <label style={{ display: "flex", flexDirection: "column", gap: 5 }}>
          <span className="field-label">{acepta ? "Mensaje para el médico (opcional)" : "Motivo del rechazo (lo ve el médico)"}</span>
          <textarea value={respuesta} onChange={(e) => setRespuesta(e.target.value)} rows={2} maxLength={1500} autoFocus placeholder={acepta ? "Ej.: Aceptada. Se avisará a los pacientes." : "Ej.: No hay quién cubra la agenda en esas fechas."} />
        </label>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", flexWrap: "wrap" }}>
          <button type="button" className="btn btn-quiet" onClick={() => setDecidir(null)}>Volver</button>
          <button type="button" className={acepta ? "btn btn-primary" : "btn btn-danger"} disabled={ocupado || (!acepta && respuesta.trim().length < 3)} onClick={() => void resolver()}>
            {acepta ? <><CheckCircle2 size={15} /> Confirmar: aceptar</> : <><XCircle size={15} /> Confirmar: rechazar</>}
          </button>
        </div>
      </div>
    );
  }
  return (
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: alineado === "end" ? "flex-end" : "flex-start" }}>
      <button type="button" className="btn btn-quiet" onClick={() => setDecidir("rechazada")} style={{ color: "#b91c1c" }}>
        <XCircle size={15} /> Rechazar
      </button>
      <button type="button" className="btn btn-primary" onClick={() => setDecidir("aceptada")}>
        <CheckCircle2 size={15} /> Aceptar
      </button>
    </div>
  );
}

/** Paso 4: enviar la aceptada a Central de Turnos con una nota interna (no la ve el médico). */
export function PanelEnvio({ s, onHecho, abierto = false }: { s: Solicitud; onHecho: (s: Solicitud) => void; abierto?: boolean }) {
  const [ver, setVer] = useState(abierto);
  const [nota, setNota] = useState("");
  const [ocupado, setOcupado] = useState(false);

  const enviar = async () => {
    setOcupado(true);
    const r = await accionSolicitud("/api/cancelaciones", s.id, "/enviar", { nota }, `${s.numero} enviada a Central de Turnos.`);
    setOcupado(false);
    if (r) {
      setNota("");
      onHecho(r);
    }
  };

  if (!ver) {
    return (
      <div style={{ display: "flex", justifyContent: "flex-end" }}>
        <button type="button" className="btn btn-primary" onClick={() => setVer(true)}>
          <Send size={15} /> Enviar a Central de Turnos
        </button>
      </div>
    );
  }
  return (
    <div className="can-decidir envio">
      <strong>Enviar a Central de Turnos</strong>
      <span style={S.small}>Le aparece a Central como «por cancelar», con esta nota. El médico no la ve.</span>
      <label style={{ display: "flex", flexDirection: "column", gap: 5 }}>
        <span className="field-label">Nota interna para Central (opcional)</span>
        <textarea value={nota} onChange={(e) => setNota(e.target.value)} rows={2} maxLength={1500} autoFocus placeholder="Ej.: Ofrecer a los pacientes turno con el Dr. Paz. Prioridad: empieza el lunes." />
      </label>
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", flexWrap: "wrap" }}>
        {!abierto && <button type="button" className="btn btn-quiet" onClick={() => setVer(false)}>Volver</button>}
        <button type="button" className="btn btn-primary" disabled={ocupado} onClick={() => void enviar()}>
          <Send size={15} /> Enviar
        </button>
      </div>
    </div>
  );
}

/** Tarjeta de la bandeja: todo lo necesario para trabajar la solicitud, con el botón del paso en que está. */
export function TarjetaSolicitud({ s, puede, onAbrir, onCambio }: { s: Solicitud; puede: Puede; onAbrir: (id: number) => void; onCambio: () => void }) {
  const devuelta = devueltaPorCentral(s);
  const motivoMeta = MOTIVOS.find((m) => m.key === s.motivo);
  return (
    <article className={`can-tarjeta etapa-${s.estado}${s.excepcional ? " excepcional" : ""}`}>
      <header className="can-tarjeta-cab">
        <div style={{ minWidth: 0 }}>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <strong style={{ fontSize: 16 }}>{s.prestador}</strong>
            <span style={{ fontFamily: "ui-monospace, monospace", fontSize: 12, fontWeight: 700, ...S.muted }}>{s.numero}</span>
            <EstadoPill estado={s.estado} />
          </div>
          <div style={{ ...S.small, display: "flex", gap: 10, flexWrap: "wrap", marginTop: 2 }}>
            <span>{s.servicio}</span>
            <span>Mat. {s.matricula}</span>
            {s.telefono && <span style={{ display: "inline-flex", gap: 4, alignItems: "center" }}><Phone size={12} /> {s.telefono}</span>}
            <span>Recibida {fechaHora(s.createdAt)}</span>
          </div>
        </div>
        <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
          <AnticipacionPill s={s} />
          <UrgenciaPill desde={s.fechaDesde} hasta={s.fechaHasta} />
        </div>
      </header>

      {devuelta && (
        <div className="can-aviso devuelta">
          <Undo2 size={16} style={{ flex: "0 0 auto" }} />
          <div><strong>Central de Turnos la devolvió:</strong> {devuelta}</div>
        </div>
      )}
      {s.excepcional && (s.estado === "pendiente" || s.estado === "en_analisis") && (
        <div className="can-aviso excepcional">
          <AlertTriangle size={16} style={{ flex: "0 0 auto" }} />
          <div>
            <strong>Excepcional ({s.anticipacionHabiles} de {ANTICIPACION} días hábiles).</strong> {s.justificacion}
          </div>
        </div>
      )}
      {s.estado === "aceptada" && (
        <div className="can-aviso aceptada">
          <CheckCircle2 size={16} style={{ flex: "0 0 auto" }} />
          <div><strong>Aceptada por {s.resueltoPor}</strong> · {fechaHora(s.resueltoAt)}. Falta enviarla a Central de Turnos.{s.respuesta ? ` Mensaje al médico: «${s.respuesta}»` : ""}</div>
        </div>
      )}

      <div className="can-tarjeta-cuerpo">
        <div>
          <div style={S.label}>Agenda a cancelar · {resumenDias(s.dias)}</div>
          <table className="can-dias">
            <tbody>
              {s.dias.map((d, i) => (
                <tr key={i}>
                  <td style={{ fontWeight: 600, textTransform: "capitalize" }}>{fechaLarga(d.fecha)}</td>
                  <td>{fechaAr(d.fecha)}</td>
                  <td style={{ whiteSpace: "nowrap" }}>{d.desde} a {d.hasta}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {s.fechaReprogramacion && <div style={{ fontSize: 13, marginTop: 6 }}><strong>Reprogramación:</strong> {fechaAr(s.fechaReprogramacion)}</div>}
        </div>
        <dl className="can-datos">
          <dt>Motivo</dt>
          <dd>{s.motivoLabel}{s.motivoDetalle ? ` — ${s.motivoDetalle}` : ""}</dd>
          {s.pideConstancia && (
            <>
              <dt>Constancia</dt>
              <dd>{s.constanciaRecibida ? "Recibida" : <span style={{ color: "#8a3b0c" }}>Falta {motivoMeta?.constancia ?? "la constancia"}</span>}</dd>
            </>
          )}
          <dt>Pacientes agendados</dt>
          <dd>{s.pacientesAgendados ? "Sí" : "No"}</dd>
          <dt>Colega que atiende</dt>
          <dd>{s.hayColega ? <span style={{ display: "inline-flex", gap: 4, alignItems: "center" }}><UserRound size={13} /> {s.colega}</span> : "No hay"}</dd>
        </dl>
      </div>

      <footer className="can-tarjeta-pie">
        <button type="button" className="btn btn-quiet" onClick={() => onAbrir(s.id)}>Ver todo</button>
        {puede.eliminar && (
          <button type="button" className="btn btn-quiet" style={{ color: "#b91c1c" }} title="Sacarla del sistema (mal cargada o duplicada)" onClick={() => void eliminarSolicitud(s).then((ok) => ok && onCambio())}>
            <Trash2 size={15} /> Eliminar
          </button>
        )}
        <div style={{ flex: "1 1 320px" }}>
          {!puede.resolver ? (
            <div style={{ ...S.small, textAlign: "right" }}>Tu permiso es solo para ver.</div>
          ) : s.estado === "pendiente" ? (
            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <button type="button" className="btn btn-primary" onClick={() => onAbrir(s.id)}>
                <FolderOpen size={15} /> Abrir y analizar
              </button>
            </div>
          ) : s.estado === "en_analisis" ? (
            <PanelDecision s={s} onHecho={onCambio} />
          ) : s.estado === "aceptada" ? (
            puede.enviar ? <PanelEnvio s={s} onHecho={onCambio} /> : <div style={{ ...S.small, textAlign: "right" }}>Falta enviarla a Central: lo hace quien tiene ese permiso.</div>
          ) : null}
        </div>
      </footer>
    </article>
  );
}
