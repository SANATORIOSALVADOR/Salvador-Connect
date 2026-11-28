import { useMemo, useState } from "react";
import { CalendarCheck2, FileSpreadsheet, MessageSquareText, Phone, RotateCcw, Undo2, UserRound } from "lucide-react";
import { S, SegControl, Vacio } from "../administracion/ui";
import { fechaAr, fechaHora, fechaLarga, resumenDias, type Solicitud } from "./api";
import { accionSolicitud } from "./Decision";
import { BarraFiltros, FILTROS_VACIOS, diasHasta, hayFiltros, hoyLocal, pasaFiltros, serviciosDe, UrgenciaPill, type Filtros, type Puede } from "./compartido";

// Central de Turnos: recibe lo que Cancelaciones Médicos aceptó y envió, cancela la agenda en el sistema de agendas
// y confirma que quedó cancelada (o la devuelve si no se puede).

export type VistaCentral = "por_cancelar" | "confirmadas" | "todas";
const BASE = "/api/turnos";

export function Central({ filas, puede, vista, setVista, urgentes, setUrgentes, onAbrir, onCambio }: { filas: Solicitud[]; puede: Puede; vista: VistaCentral; setVista: (v: VistaCentral) => void; urgentes: boolean; setUrgentes: (v: boolean) => void; onAbrir: (id: number) => void; onCambio: () => void }) {
  const [f, setF] = useState<Filtros>(FILTROS_VACIOS);

  const porCancelar = filas.filter((s) => s.estado === "en_central");
  const confirmadas = filas.filter((s) => s.estado === "agenda_cancelada");

  const lista = useMemo(() => {
    const base = vista === "por_cancelar" ? filas.filter((s) => s.estado === "en_central") : vista === "confirmadas" ? filas.filter((s) => s.estado === "agenda_cancelada") : filas;
    const out = base.filter((s) => pasaFiltros(s, f) && (!urgentes || (s.estado === "en_central" && diasHasta(s.fechaDesde) <= 3)));
    // Por cancelar: primero la agenda más próxima. Confirmadas: la última confirmada arriba.
    return vista === "confirmadas"
      ? out.sort((a, b) => (b.agendaCanceladaAt ?? "").localeCompare(a.agendaCanceladaAt ?? ""))
      : out.sort((a, b) => Number(b.estado === "en_central") - Number(a.estado === "en_central") || a.fechaDesde.localeCompare(b.fechaDesde));
  }, [filas, vista, f, urgentes]);

  const exportar = async () => {
    const XLSX = await import("xlsx");
    const filasX = lista.flatMap((s) =>
      s.dias.map((d) => ({
        "N° trámite": s.numero,
        Estado: s.estado === "agenda_cancelada" ? "Agenda cancelada" : "Por cancelar",
        Prestador: s.prestador,
        Matrícula: s.matricula,
        Servicio: s.servicio,
        Teléfono: s.telefono,
        "Fecha a cancelar": fechaAr(d.fecha),
        Desde: d.desde,
        Hasta: d.hasta,
        Motivo: s.motivoLabel,
        "Pacientes agendados": s.pacientesAgendados ? "Sí" : "No",
        "Colega que atiende": s.hayColega ? s.colega : "No",
        "Fecha de reprogramación": fechaAr(s.fechaReprogramacion),
        "Enviada por": s.enviadaPor,
        "Enviada el": fechaHora(s.enviadaAt),
        "Nota interna": s.notaEnvio,
        "Confirmada por": s.agendaCanceladaPor,
        "Confirmada el": fechaHora(s.agendaCanceladaAt),
        Observación: s.centralNota,
      })),
    );
    const ws = XLSX.utils.json_to_sheet(filasX);
    ws["!cols"] = Object.keys(filasX[0] ?? { a: 1 }).map((k) => ({ wch: Math.max(12, Math.min(40, k.length + 4)) }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Central de Turnos");
    XLSX.writeFile(wb, `central-turnos-${hoyLocal()}.xlsx`, { compression: true });
  };

  const vacioInicial = vista === "por_cancelar" && !hayFiltros(f) && !urgentes;
  return (
    <section className="card" style={{ ...S.card, display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" }}>
        <SegControl
          value={vista}
          onChange={(v) => { setVista(v); if (v !== "por_cancelar") setUrgentes(false); }}
          label="Vista"
          opciones={[
            { value: "por_cancelar", label: `Por cancelar ${porCancelar.length}` },
            { value: "confirmadas", label: `Confirmadas ${confirmadas.length}` },
            { value: "todas", label: "Todas" },
          ]}
        />
        {puede.exportarCentral && (
          <button type="button" className="btn btn-quiet" onClick={() => void exportar()} disabled={!lista.length}>
            <FileSpreadsheet size={15} /> Exportar ({lista.length})
          </button>
        )}
      </div>
      <BarraFiltros
        f={f}
        set={setF}
        servicios={serviciosDe(filas)}
        extra={
          <>
            {vista === "por_cancelar" && (
              <label className="can-check">
                <input type="checkbox" checked={urgentes} onChange={(e) => setUrgentes(e.target.checked)} /> Solo urgentes (empiezan en 3 días o menos)
              </label>
            )}
            {(hayFiltros(f) || urgentes) && <button type="button" className="btn btn-quiet" onClick={() => { setF(FILTROS_VACIOS); setUrgentes(false); }}>Limpiar filtros</button>}
          </>
        }
      />

      {!lista.length ? (
        <Vacio
          titulo={vacioInicial ? "No hay agendas para cancelar" : "No hay solicitudes con estos filtros"}
          texto={vacioInicial ? "Cuando Cancelaciones Médicos acepte y envíe un pedido, aparece acá con los datos para cancelar la agenda." : undefined}
        />
      ) : vista === "confirmadas" ? (
        <TablaConfirmadas filas={lista} onAbrir={onAbrir} />
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {lista.map((s) => <TarjetaCentral key={s.id} s={s} puede={puede} onAbrir={onAbrir} onCambio={onCambio} />)}
        </div>
      )}
    </section>
  );
}

/** La nota interna que dejó quien la envió: es lo primero que tiene que leer Central. */
export function NotaEnvio({ s }: { s: Solicitud }) {
  return (
    <div className="can-aviso nota">
      <MessageSquareText size={16} style={{ flex: "0 0 auto" }} />
      <div>
        <strong>Enviada por {s.enviadaPor || "—"}</strong> · {fechaHora(s.enviadaAt)}
        <div style={{ marginTop: 2, whiteSpace: "pre-wrap" }}>{s.notaEnvio || <span style={S.small}>Sin nota interna.</span>}</div>
      </div>
    </div>
  );
}

/** Confirmar la cancelación o devolverla. Lo usan la tarjeta y el detalle. */
export function PanelCentral({ s, onHecho, alineado = "end", confirmar = true, devolver = true }: { s: Solicitud; onHecho: (s: Solicitud) => void; alineado?: "start" | "end"; confirmar?: boolean; devolver?: boolean }) {
  const [modo, setModo] = useState<"confirmar" | "devolver" | null>(null);
  const [texto, setTexto] = useState("");
  const [ocupado, setOcupado] = useState(false);

  const enviar = async () => {
    setOcupado(true);
    const r =
      modo === "devolver"
        ? await accionSolicitud(BASE, s.id, "/devolver", { motivo: texto }, `${s.numero} devuelta a Cancelaciones Médicos.`)
        : await accionSolicitud(BASE, s.id, "/confirmar", { nota: texto }, `Listo: agenda de ${s.prestador} confirmada como cancelada.`);
    setOcupado(false);
    if (r) {
      setModo(null);
      setTexto("");
      onHecho(r);
    }
  };

  if (modo) {
    const dev = modo === "devolver";
    return (
      <div className={`can-decidir ${dev ? "rechaza" : "confirma"}`}>
        <strong>{dev ? "Devolver a Cancelaciones Médicos" : "Confirmar que la agenda quedó cancelada"}</strong>
        <span style={S.small}>{dev ? "Vuelve a quien la envió para que la revise." : "Hacelo cuando ya la cancelaste en el sistema de agendas. Le llega el aviso a quien la envió y el médico ve «agenda cancelada»."}</span>
        <label style={{ display: "flex", flexDirection: "column", gap: 5 }}>
          <span className="field-label">{dev ? "¿Por qué no se puede cancelar?" : "Observación (opcional)"}</span>
          <textarea rows={2} value={texto} onChange={(e) => setTexto(e.target.value)} maxLength={1000} autoFocus placeholder={dev ? "Ej.: El médico no tiene agenda ese día; revisar las fechas." : "Ej.: Se avisó a los 6 pacientes; 4 reprogramados para el 15/12."} />
        </label>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", flexWrap: "wrap" }}>
          <button type="button" className="btn btn-quiet" onClick={() => setModo(null)}>Volver</button>
          {dev ? (
            <button type="button" className="btn btn-danger" disabled={ocupado || texto.trim().length < 3} onClick={() => void enviar()}>
              <Undo2 size={15} /> Devolver
            </button>
          ) : (
            <button type="button" className="btn btn-primary" disabled={ocupado} onClick={() => void enviar()}>
              <CalendarCheck2 size={15} /> Confirmar cancelación
            </button>
          )}
        </div>
      </div>
    );
  }
  return (
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: alineado === "end" ? "flex-end" : "flex-start" }}>
      {devolver && (
        <button type="button" className="btn btn-quiet" onClick={() => setModo("devolver")} title="Si no se puede cancelar (fechas o datos que no cierran)">
          <Undo2 size={15} /> No se puede: devolver
        </button>
      )}
      {confirmar && <button type="button" className="btn btn-primary" onClick={() => setModo("confirmar")}>
        <CalendarCheck2 size={15} /> Agenda cancelada: confirmar
      </button>}
    </div>
  );
}

/** Deshacer una confirmación hecha por error. */
export function PanelDeshacer({ s, onHecho }: { s: Solicitud; onHecho: (s: Solicitud) => void }) {
  const [motivo, setMotivo] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  if (motivo === null) {
    return (
      <button type="button" className="btn btn-quiet" style={{ alignSelf: "flex-start", fontSize: 12.5 }} onClick={() => setMotivo("")}>
        <RotateCcw size={14} /> Deshacer la confirmación
      </button>
    );
  }
  return (
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
      <input value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="¿Por qué se deshace? Queda en el historial" maxLength={300} style={{ flex: "1 1 220px" }} autoFocus aria-label="Motivo para deshacer" />
      <button type="button" className="btn btn-quiet" onClick={() => setMotivo(null)}>Volver</button>
      <button
        type="button"
        className="btn btn-danger"
        disabled={ocupado || motivo.trim().length < 3}
        onClick={async () => {
          setOcupado(true);
          const r = await accionSolicitud(BASE, s.id, "/deshacer", { motivo }, "Volvió a «por cancelar».");
          setOcupado(false);
          if (r) {
            setMotivo(null);
            onHecho(r);
          }
        }}
      >
        Deshacer
      </button>
    </div>
  );
}

/** Lo que necesita Central para cancelar la agenda, sin abrir el detalle. */
function TarjetaCentral({ s, puede, onAbrir, onCambio }: { s: Solicitud; puede: Puede; onAbrir: (id: number) => void; onCambio: () => void }) {
  const confirmada = s.estado === "agenda_cancelada";
  return (
    <article className={`can-tarjeta etapa-${s.estado}`}>
      <header className="can-tarjeta-cab">
        <div style={{ minWidth: 0 }}>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <strong style={{ fontSize: 16 }}>{s.prestador}</strong>
            <span style={{ fontFamily: "ui-monospace, monospace", fontSize: 12, fontWeight: 700, ...S.muted }}>{s.numero}</span>
          </div>
          <div style={{ ...S.small, display: "flex", gap: 10, flexWrap: "wrap", marginTop: 2 }}>
            <span>{s.servicio}</span>
            <span>Mat. {s.matricula}</span>
            {s.telefono && <span style={{ display: "inline-flex", gap: 4, alignItems: "center" }}><Phone size={12} /> {s.telefono}</span>}
          </div>
        </div>
        <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
          {confirmada ? <span className="can-ok"><CalendarCheck2 size={14} /> Agenda cancelada</span> : <UrgenciaPill desde={s.fechaDesde} hasta={s.fechaHasta} />}
        </div>
      </header>

      <NotaEnvio s={s} />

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
          {s.fechaReprogramacion && <div style={{ fontSize: 13, marginTop: 6 }}><strong>Reprogramar a partir del:</strong> {fechaAr(s.fechaReprogramacion)}</div>}
        </div>
        <dl className="can-datos">
          <dt>Motivo</dt>
          <dd>{s.motivoLabel}{s.motivoDetalle ? ` — ${s.motivoDetalle}` : ""}</dd>
          <dt>Pacientes agendados</dt>
          <dd>{s.pacientesAgendados ? <strong>Sí: hay que avisarles</strong> : "No"}</dd>
          <dt>Colega que atiende</dt>
          <dd>{s.hayColega ? <span style={{ display: "inline-flex", gap: 4, alignItems: "center" }}><UserRound size={13} /> {s.colega}</span> : "No hay"}</dd>
          {confirmada && (
            <>
              <dt>Confirmada</dt>
              <dd>
                {s.agendaCanceladaPor} · {fechaHora(s.agendaCanceladaAt)}
                {s.centralNota && <div style={{ ...S.small, marginTop: 2 }}>{s.centralNota}</div>}
              </dd>
            </>
          )}
        </dl>
      </div>

      <footer className="can-tarjeta-pie">
        <button type="button" className="btn btn-quiet" onClick={() => onAbrir(s.id)}>Ver todo</button>
        <div style={{ flex: "1 1 320px" }}>
          {confirmada ? null : puede.cancelar || puede.devolver ? <PanelCentral s={s} onHecho={onCambio} confirmar={puede.cancelar} devolver={puede.devolver} /> : <div style={{ ...S.small, textAlign: "right" }}>Tu permiso es solo para ver.</div>}
        </div>
      </footer>
    </article>
  );
}

function TablaConfirmadas({ filas, onAbrir }: { filas: Solicitud[]; onAbrir: (id: number) => void }) {
  return (
    <div style={{ overflowX: "auto", border: "1px solid hsl(var(--border))", borderRadius: 12 }}>
      <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 820 }}>
        <thead>
          <tr>
            <th style={S.th}>Trámite</th>
            <th style={S.th}>Prestador</th>
            <th style={S.th}>Agenda cancelada</th>
            <th style={S.th}>Enviada por</th>
            <th style={S.th}>Confirmada por</th>
            <th style={S.th}>Observación</th>
          </tr>
        </thead>
        <tbody>
          {filas.map((s) => (
            <tr key={s.id} className="can-fila" onClick={() => onAbrir(s.id)} tabIndex={0} onKeyDown={(e) => e.key === "Enter" && onAbrir(s.id)} style={{ cursor: "pointer" }}>
              <td style={S.td}><span style={{ fontFamily: "ui-monospace, monospace", fontWeight: 700 }}>{s.numero}</span></td>
              <td style={S.td}>
                <div style={{ fontWeight: 600 }}>{s.prestador}</div>
                <div style={S.small}>{s.servicio} · {s.motivoLabel}</div>
              </td>
              <td style={S.td}>{resumenDias(s.dias)}</td>
              <td style={S.td}>
                <div>{s.enviadaPor || "—"}</div>
                <div style={S.small}>{fechaHora(s.enviadaAt)}</div>
              </td>
              <td style={S.td}>
                <div>{s.agendaCanceladaPor}</div>
                <div style={S.small}>{fechaHora(s.agendaCanceladaAt)}</div>
              </td>
              <td style={{ ...S.td, maxWidth: 260 }}><span style={S.small}>{s.centralNota || "—"}</span></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
