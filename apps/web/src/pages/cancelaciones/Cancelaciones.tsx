import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowRight, BellRing, CalendarCheck2, Download, ExternalLink, Eye, EyeOff, FileSpreadsheet, Printer, QrCode, Undo2 } from "lucide-react";
import { avisar } from "@/components/feedback";
import { useApariencia } from "@/pages/shared/apariencia";
import { Modal, S, SegControl, Vacio } from "../administracion/ui";
import { ESTADO_META, RUTA_PUBLICA, api, fechaAr, fechaHora, resumenDias, type Estado, type Solicitud } from "./api";
import { AnticipacionPill, BarraFiltros, EstadoPill, FILTROS_VACIOS, hayFiltros, hoyLocal, pasaFiltros, puedeDe, serviciosDe, type Filtros, type Me } from "./compartido";
import { devueltaPorCentral, TarjetaSolicitud } from "./Decision";
import { DetalleModal, escapar } from "./Detalle";
import { Historial } from "./Historial";

// Medical → Cancelaciones Médicos (quien recibe los pedidos de los médicos):
//   1 llega el pedido (alerta de nuevo) → 2 se abre y analiza → 3 se acepta o rechaza →
//   4 se envía a Central de Turnos con una nota interna → 5 Central confirma que canceló la agenda (aviso de vuelta).
// Central de Turnos tiene su propio módulo y pantalla (Turnos.tsx).

export type Lista = {
  filas: Solicitud[];
  porEstado: Record<Estado, number>;
  resumen: { pendientes: number; enAnalisis: number; excepcionales: number; porEnviar: number; porCancelar: number; urgentesCentral: number; confirmadas: number } | null;
  anticipacionMinima: number;
};
type FiltroEstado = "trabajo" | Estado | "todas";
type Vista = "bandeja" | "historial";

const FILTROS: { value: FiltroEstado; label: string }[] = [
  { value: "trabajo", label: "Para trabajar" },
  { value: "pendiente", label: "Nuevas" },
  { value: "en_analisis", label: "En análisis" },
  { value: "aceptada", label: "Por enviar" },
  { value: "en_central", label: "En Central" },
  { value: "agenda_cancelada", label: "Canceladas" },
  { value: "rechazada", label: "Rechazadas" },
  { value: "anulada", label: "Anuladas" },
  { value: "todas", label: "Todas" },
];
const EN_TARJETAS: FiltroEstado[] = ["trabajo", "pendiente", "en_analisis", "aceptada"];
const ORDEN: Partial<Record<Estado, number>> = { pendiente: 0, en_analisis: 1, aceptada: 2 };

/** Se refresca solo cada minuto para que las alertas aparezcan sin recargar. */
export function useLista(url: string) {
  const [lista, setLista] = useState<Lista | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cargar = useCallback(async () => {
    try {
      setLista(await api<Lista>(url));
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }, [url]);
  useEffect(() => {
    void cargar();
    const t = window.setInterval(() => document.visibilityState === "visible" && void cargar(), 60_000);
    return () => window.clearInterval(t);
  }, [cargar]);
  return { lista, error, cargar };
}

export function useMe() {
  const [me, setMe] = useState<Me | null>(null);
  useEffect(() => {
    api<Me>("/api/auth/me").then(setMe).catch(() => setMe(null));
  }, []);
  return me;
}

export default function CancelacionesPage() {
  const me = useMe();
  const puede = puedeDe(me);
  const { lista, error, cargar } = useLista("/api/cancelaciones");
  const inicial = useMemo(() => new URLSearchParams(window.location.search), []);
  const [vista, setVista] = useState<Vista>(inicial.get("vista") === "historial" ? "historial" : "bandeja");
  const [estado, setEstado] = useState<FiltroEstado>((FILTROS.find((f) => f.value === inicial.get("estado"))?.value ?? "trabajo") as FiltroEstado);
  const [f, setF] = useState<Filtros>(FILTROS_VACIOS);
  const [soloExcepcionales, setSoloExcepcionales] = useState(false);
  const [abierta, setAbierta] = useState<number | null>(inicial.get("id") ? Number(inicial.get("id")) : null);
  const [qr, setQr] = useState(false);

  const todas = lista?.filas ?? [];
  const pe = lista?.porEstado;
  const filas = useMemo(() => {
    const out = todas.filter(
      (s) =>
        (estado === "todas" || (estado === "trabajo" ? s.estado in ORDEN : s.estado === estado)) &&
        (!soloExcepcionales || s.excepcional) &&
        pasaFiltros(s, f),
    );
    // Lo que hay que trabajar: primero las devueltas por Central, después por paso y por la agenda más próxima.
    return EN_TARJETAS.includes(estado)
      ? out.sort((a, b) => Number(Boolean(devueltaPorCentral(b))) - Number(Boolean(devueltaPorCentral(a))) || (ORDEN[a.estado] ?? 9) - (ORDEN[b.estado] ?? 9) || a.fechaDesde.localeCompare(b.fechaDesde))
      : out;
  }, [todas, estado, soloExcepcionales, f]);

  const devueltas = todas.filter((s) => s.estado === "en_analisis" && devueltaPorCentral(s)).length;
  const r = lista?.resumen;
  const irA = (e: FiltroEstado) => {
    setVista("bandeja");
    setEstado(e);
  };

  const exportar = async () => {
    const XLSX = await import("xlsx");
    const filasX = filas.flatMap((s) =>
      s.dias.map((d) => ({
        "N° trámite": s.numero,
        Recibida: fechaHora(s.createdAt),
        Estado: ESTADO_META[s.estado].label,
        Prestador: s.prestador,
        Matrícula: s.matricula,
        DNI: s.dni,
        Servicio: s.servicio,
        Teléfono: s.telefono,
        "Fecha a cancelar": fechaAr(d.fecha),
        Desde: d.desde,
        Hasta: d.hasta,
        Motivo: s.motivoLabel,
        "Detalle del motivo": s.motivoDetalle,
        "Pacientes agendados": s.pacientesAgendados ? "Sí" : "No",
        "Colega que atiende": s.hayColega ? s.colega : "No",
        "Días hábiles de anticipación": s.anticipacionHabiles,
        Excepcional: s.excepcional ? "Sí" : "No",
        "Motivo de la urgencia": s.justificacion,
        "Fecha de reprogramación": fechaAr(s.fechaReprogramacion),
        "Respuesta al médico": s.respuesta,
        "Resuelta por": s.resueltoPor,
        "Resuelta el": fechaHora(s.resueltoAt),
        "Enviada a Central por": s.enviadaPor,
        "Enviada el": fechaHora(s.enviadaAt),
        "Nota para Central": s.notaEnvio,
        "Confirmada por Central": s.agendaCanceladaPor,
        "Confirmada el": fechaHora(s.agendaCanceladaAt),
        "Observación de Central": s.centralNota,
      })),
    );
    const ws = XLSX.utils.json_to_sheet(filasX);
    ws["!cols"] = Object.keys(filasX[0] ?? { a: 1 }).map((k) => ({ wch: Math.max(12, Math.min(40, k.length + 4)) }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Cancelaciones");
    XLSX.writeFile(wb, `cancelaciones-agenda-${hoyLocal()}.xlsx`, { compression: true });
  };

  return (
    <div className="content-wrap" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <header style={{ display: "flex", flexWrap: "wrap", gap: 14, alignItems: "flex-end", justifyContent: "space-between" }}>
        <div style={{ minWidth: 0 }}>
          <div className="eyebrow">Medical / Cancelaciones Médicos</div>
          <h1 className="page-title">Cancelaciones de agenda</h1>
          <p className="page-subtitle">Pedidos de los médicos por QR: abrilos, analizalos, aceptalos o rechazalos y enviá los aceptados a Central de Turnos.</p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }} className="no-print">
          <button type="button" className="btn btn-quiet" onClick={() => setQr(true)}>
            <QrCode size={15} /> QR del formulario
          </button>
          {puede.exportar && vista === "bandeja" && (
            <button type="button" className="btn btn-quiet" onClick={() => void exportar()} disabled={!filas.length}>
              <FileSpreadsheet size={15} /> Exportar ({filas.length})
            </button>
          )}
        </div>
      </header>

      {lista && (
        <Alertas>
          {(pe?.pendiente ?? 0) > 0 && (
            <Alerta tono="alta" icono={<BellRing size={18} />} onClick={() => irA("pendiente")} accion="Ver nuevas">
              <strong>{pe!.pendiente === 1 ? "1 solicitud nueva sin abrir" : `${pe!.pendiente} solicitudes nuevas sin abrir`}</strong>
              {r?.excepcionales ? ` · ${r.excepcionales} excepcional${r.excepcionales === 1 ? "" : "es"} (menos de 15 días hábiles)` : ""}
            </Alerta>
          )}
          {devueltas > 0 && (
            <Alerta tono="alta" icono={<Undo2 size={18} />} onClick={() => irA("en_analisis")} accion="Revisar">
              <strong>{devueltas === 1 ? "Central de Turnos devolvió 1 solicitud" : `Central de Turnos devolvió ${devueltas} solicitudes`}</strong> · no se pudo cancelar la agenda
            </Alerta>
          )}
          {(pe?.aceptada ?? 0) > 0 && (
            <Alerta tono="media" icono={<ArrowRight size={18} />} onClick={() => irA("aceptada")} accion="Enviar">
              <strong>{pe!.aceptada === 1 ? "1 aceptada sin enviar a Central de Turnos" : `${pe!.aceptada} aceptadas sin enviar a Central de Turnos`}</strong>
            </Alerta>
          )}
          {(r?.confirmadas ?? 0) > 0 && (
            <Alerta tono="ok" icono={<CalendarCheck2 size={18} />} onClick={() => irA("agenda_cancelada")} accion="Ver">
              <strong>Central de Turnos confirmó {r!.confirmadas === 1 ? "1 agenda cancelada" : `${r!.confirmadas} agendas canceladas`}</strong> en los últimos 3 días
            </Alerta>
          )}
        </Alertas>
      )}

      <Flujo pe={pe} actual={vista === "bandeja" ? estado : null} onPaso={irA} />

      <div className="gm-tabs no-print" role="tablist" style={{ alignSelf: "flex-start", flexWrap: "wrap" }}>
        {(
          [
            ["bandeja", "Bandeja"],
            ...(puede.historial ? [["historial", "Historial"]] : []),
          ] as [Vista, string][]
        ).map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={vista === id} className={`gm-tab${vista === id ? " is-active" : ""}`} onClick={() => setVista(id)}>
            {label}
          </button>
        ))}
      </div>

      {error && <div className="form-error">{error}</div>}
      {!lista && !error && <div className="skeleton" style={{ height: 160 }} />}

      {lista && vista === "historial" && puede.historial && <Historial filas={todas} exportar={puede.exportar} onAbrir={setAbierta} />}

      {lista && vista === "bandeja" && (
        <section className="card" style={{ ...S.card, display: "flex", flexDirection: "column", gap: 12 }}>
          <SegControl
            value={estado}
            onChange={(v) => setEstado(v)}
            label="Estado"
            opciones={FILTROS.map((x) => ({ value: x.value, label: !pe || x.value === "todas" ? x.label : `${x.label} ${x.value === "trabajo" ? pe.pendiente + pe.en_analisis + pe.aceptada : pe[x.value] ?? 0}` }))}
          />
          <BarraFiltros
            f={f}
            set={setF}
            servicios={serviciosDe(todas)}
            extra={
              <>
                <label className="can-check">
                  <input type="checkbox" checked={soloExcepcionales} onChange={(e) => setSoloExcepcionales(e.target.checked)} /> Solo excepcionales
                </label>
                {(hayFiltros(f) || soloExcepcionales) && (
                  <button type="button" className="btn btn-quiet" onClick={() => { setF(FILTROS_VACIOS); setSoloExcepcionales(false); }}>
                    Limpiar filtros
                  </button>
                )}
              </>
            }
          />

          {!filas.length && (
            <Vacio
              titulo={estado === "trabajo" && !hayFiltros(f) && !soloExcepcionales ? "Al día: no hay solicitudes para trabajar" : "No hay solicitudes con estos filtros"}
              texto={todas.length === 0 ? "Cuando un médico envíe un pedido desde el QR, aparece acá y te salta el aviso." : undefined}
              accion={todas.length === 0 ? <button type="button" className="btn btn-quiet" onClick={() => setQr(true)}><QrCode size={15} /> Ver el QR para los médicos</button> : undefined}
            />
          )}
          {filas.length > 0 && EN_TARJETAS.includes(estado) && (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {filas.map((s) => <TarjetaSolicitud key={s.id} s={s} puede={puede} onAbrir={setAbierta} onCambio={() => void cargar()} />)}
            </div>
          )}
          {filas.length > 0 && !EN_TARJETAS.includes(estado) && <Tabla filas={filas} onAbrir={setAbierta} />}
        </section>
      )}

      {abierta != null && <DetalleModal id={abierta} modo="recepcion" puede={puede} onClose={() => setAbierta(null)} onCambio={() => void cargar()} onAbrir={setAbierta} />}
      {qr && <QrModal onClose={() => setQr(false)} />}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------

export function Alertas({ children }: { children: ReactNode }) {
  const hijos = (Array.isArray(children) ? children : [children]).filter(Boolean);
  if (!hijos.length) return null;
  return <div className="can-alertas" role="status">{children}</div>;
}

export function Alerta({ tono, icono, children, accion, onClick }: { tono: "alta" | "media" | "ok"; icono: ReactNode; children: ReactNode; accion: string; onClick: () => void }) {
  return (
    <div className={`can-alerta ${tono}`}>
      <span className="can-alerta-ico" aria-hidden="true">{icono}</span>
      <div style={{ flex: 1, minWidth: 0 }}>{children}</div>
      <button type="button" className="btn btn-quiet" onClick={onClick}>{accion}</button>
    </div>
  );
}

type Paso = "pendiente" | "en_analisis" | "aceptada" | "en_central" | "agenda_cancelada";

/** El circuito con cuántas hay en cada paso; cada paso filtra la bandeja. */
function Flujo({ pe, actual, onPaso }: { pe?: Record<Estado, number>; actual: FiltroEstado | null; onPaso: (p: FiltroEstado) => void }) {
  const pasos: { key: Paso; titulo: string; quien: string }[] = [
    { key: "pendiente", titulo: "Nuevas", quien: "Sin abrir" },
    { key: "en_analisis", titulo: "En análisis", quien: "Decidir: aceptar o rechazar" },
    { key: "aceptada", titulo: "Por enviar", quien: "Aceptadas: enviar a Central" },
    { key: "en_central", titulo: "En Central", quien: "Central cancela la agenda" },
    { key: "agenda_cancelada", titulo: "Canceladas", quien: "Confirmadas por Central" },
  ];
  const cerradas = (pe?.rechazada ?? 0) + (pe?.anulada ?? 0);
  return (
    <div className="can-flujo no-print">
      <ol style={{ gridTemplateColumns: `repeat(${pasos.length}, minmax(0, 1fr))` }}>
        {pasos.map((p, i) => {
          const n = pe?.[p.key] ?? 0;
          const mio = i < 3;
          return (
            <li key={p.key}>
              <button type="button" className={`can-flujo-paso${n && mio ? " con" : ""}${actual === p.key ? " activo" : ""} paso-${p.key}`} onClick={() => onPaso(p.key)} aria-pressed={actual === p.key}>
                <span className="can-flujo-n">{pe ? n : "—"}</span>
                <span className="can-flujo-txt">
                  <strong>{p.titulo}</strong>
                  <span>{p.quien}</span>
                </span>
              </button>
              {i < pasos.length - 1 && <ArrowRight size={16} className="can-flujo-flecha" aria-hidden="true" />}
            </li>
          );
        })}
      </ol>
      {cerradas > 0 && (
        <button type="button" className="can-flujo-cerradas" onClick={() => onPaso("rechazada")}>
          Cerradas sin cancelar: {pe?.rechazada ?? 0} rechazada{pe?.rechazada === 1 ? "" : "s"} · {pe?.anulada ?? 0} anulada{pe?.anulada === 1 ? "" : "s"} por el médico
        </button>
      )}
    </div>
  );
}

function Tabla({ filas, onAbrir }: { filas: Solicitud[]; onAbrir: (id: number) => void }) {
  return (
    <div style={{ overflowX: "auto", border: "1px solid hsl(var(--border))", borderRadius: 12 }}>
      <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 860 }}>
        <thead>
          <tr>
            <th style={S.th}>Trámite</th>
            <th style={S.th}>Prestador</th>
            <th style={S.th}>Días a cancelar</th>
            <th style={S.th}>Motivo</th>
            <th style={S.th}>Anticipación</th>
            <th style={S.th}>Estado</th>
          </tr>
        </thead>
        <tbody>
          {filas.map((s) => (
            <tr key={s.id} className="can-fila" onClick={() => onAbrir(s.id)} tabIndex={0} onKeyDown={(e) => e.key === "Enter" && onAbrir(s.id)} style={{ cursor: "pointer" }}>
              <td style={S.td}>
                <div style={{ fontFamily: "ui-monospace, monospace", fontWeight: 700 }}>{s.numero}</div>
                <div style={S.small}>{fechaHora(s.createdAt)}</div>
              </td>
              <td style={S.td}>
                <div style={{ fontWeight: 600 }}>{s.prestador}</div>
                <div style={S.small}>{s.servicio} · Mat. {s.matricula}</div>
              </td>
              <td style={S.td}>{resumenDias(s.dias)}</td>
              <td style={S.td}>{s.motivoLabel}</td>
              <td style={S.td}><AnticipacionPill s={s} /></td>
              <td style={S.td}>
                <EstadoPill estado={s.estado} />
                {s.estado === "agenda_cancelada" && <div style={{ ...S.small, marginTop: 3 }}>por {s.agendaCanceladaPor}</div>}
                {s.estado === "en_central" && <div style={{ ...S.small, marginTop: 3 }}>enviada por {s.enviadaPor}</div>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}


/**
 * Dirección del formulario para el QR: IP + puerto de Docker (ej. http://172.20.1.134:8085). Los celulares no conocen
 * el nombre local, y por IP sin puerto (80) responde otro nginx del servidor. Si se entra por IP, se usa esa misma.
 */
function urlSugerida(cfg: { ipUrl?: string | null } | null): string {
  const enIp = /^\d{1,3}(\.\d{1,3}){3}$/.test(window.location.hostname);
  const base = enIp ? window.location.origin : cfg?.ipUrl || window.location.origin;
  return base.replace(/\/+$/, "") + RUTA_PUBLICA;
}

function QrModal({ onClose }: { onClose: () => void }) {
  const [url, setUrl] = useState("");
  const [png, setPng] = useState<string | null>(null);
  const [verDireccion, setVerDireccion] = useState(false);
  const { apariencia } = useApariencia();

  useEffect(() => {
    fetch("/api/acceso", { credentials: "include" })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then((c) => setUrl((u) => u || urlSugerida(c)));
  }, []);

  useEffect(() => {
    if (!url) return;
    let vivo = true;
    import("qrcode")
      .then((QR) => QR.toDataURL(url, { width: 640, margin: 2, errorCorrectionLevel: "M" }))
      .then((d) => vivo && setPng(d))
      .catch(() => vivo && setPng(null));
    return () => {
      vivo = false;
    };
  }, [url]);

  const imprimirCartel = () => {
    if (!png) return;
    const w = window.open("", "_blank");
    if (!w) return avisar("El navegador bloqueó la ventana de impresión.", "error");
    w.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>QR · Cancelación de agenda</title>
<style>
  @page { size: A4; margin: 18mm; }
  body { font-family: system-ui, -apple-system, "Segoe UI", sans-serif; color: #111; text-align: center; margin: 0; }
  .logo { max-height: 70px; max-width: 240px; margin: 0 auto 10px; display: block; }
  h1 { font-size: 30px; margin: 6px 0 4px; }
  h2 { font-size: 18px; font-weight: 500; margin: 0 0 22px; color: #444; }
  img.qr { width: 340px; height: 340px; image-rendering: pixelated; }
  ol { text-align: left; display: inline-block; font-size: 16px; line-height: 1.6; margin: 22px auto 0; }
  .url { font-family: ui-monospace, monospace; font-size: 14px; color: #333; margin-top: 10px; word-break: break-all; }
  .nota { margin-top: 22px; font-size: 13px; color: #555; }
</style></head><body>
${apariencia.logo ? `<img class="logo" src="${apariencia.logo}" alt="">` : ""}
<div style="font-size:14px;color:#555;text-transform:uppercase;letter-spacing:.08em">${escapar(apariencia.nombre)} · Dirección Médica</div>
<h1>Cancelación de agenda de consultorio</h1>
<h2>Escaneá el código con la cámara del celular</h2>
<img class="qr" src="${png}" alt="Código QR">
<ol>
  <li><strong>Pedir cancelación de agenda:</strong> completá el formulario y guardá tu número de trámite.</li>
  <li><strong>Ver mi solicitud:</strong> con el número de trámite y tu DNI.</li>
</ol>
<div class="nota">Se pide con 15 días hábiles de anticipación. Funciona conectado al Wi-Fi del sanatorio.</div>
<script>window.onload = () => { window.print(); }</script>
</body></html>`);
    w.document.close();
  };

  return (
    <Modal
      titulo="QR del formulario para los médicos"
      onClose={onClose}
      ancho={620}
      pie={
        <>
          <a className="btn btn-quiet" href={url} target="_blank" rel="noreferrer">
            <ExternalLink size={15} /> Abrir el formulario
          </a>
          {png && (
            <a className="btn btn-quiet" href={png} download="qr-cancelacion-agenda.png">
              <Download size={15} /> Descargar imagen
            </a>
          )}
          <button type="button" className="btn btn-primary" onClick={imprimirCartel} disabled={!png}>
            <Printer size={15} /> Imprimir cartel
          </button>
        </>
      }
    >
      <div style={{ display: "flex", gap: 18, flexWrap: "wrap", alignItems: "flex-start" }}>
        <div style={{ flex: "0 0 auto", background: "#fff", padding: 8, borderRadius: 12, border: "1px solid hsl(var(--border))", margin: "0 auto" }}>
          {png ? <img src={png} alt="Código QR del formulario" width={220} height={220} style={{ display: "block", imageRendering: "pixelated" }} /> : <div className="skeleton" style={{ width: 220, height: 220 }} />}
        </div>
        <div style={{ flex: "1 1 260px", display: "flex", flexDirection: "column", gap: 10, fontSize: 13.5 }}>
          <p style={{ margin: 0 }}>
            Es un único QR para todos los médicos. Al escanearlo eligen <strong>Pedir cancelación de agenda</strong> o <strong>Ver mi solicitud</strong>. No necesitan usuario del sistema.
          </p>
          <span className="field-hint">Funciona solo dentro de la red / Wi-Fi del sanatorio.</span>
          {/* La dirección interna queda oculta: solo se muestra (y se corrige) si hace falta. */}
          {verDireccion ? (
            <label style={{ display: "flex", flexDirection: "column", gap: 5 }}>
              <span className="field-label">Dirección que abre el QR</span>
              <input value={url} onChange={(e) => setUrl(e.target.value)} spellCheck={false} autoComplete="off" />
              <span className="field-hint">IP y puerto del sistema: los celulares no conocen el nombre local.</span>
              <button type="button" className="btn btn-quiet" style={{ alignSelf: "flex-start" }} onClick={() => setVerDireccion(false)}>
                <EyeOff size={15} /> Ocultar dirección
              </button>
            </label>
          ) : (
            <button type="button" className="btn btn-quiet" style={{ alignSelf: "flex-start", fontSize: 12.5 }} onClick={() => setVerDireccion(true)}>
              <Eye size={15} /> Ver o corregir la dirección
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}

