import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, ChevronDown, ChevronRight, FileSpreadsheet, History, Link2, MessageSquareText, Search, Settings2, Trash2, Upload } from "lucide-react";
import { avisar, confirmar } from "@/components/feedback";
import { Kpi, Modal, Pill, S, SegControl, Vacio } from "../administracion/ui";
import { leerExcelReloj, type Lectura } from "./reloj";

// Guardias Médicas → Control horario: horas de guardia (calendario) contra horas del reloj de fichaje.
// Histórico por mes; las diferencias se pueden justificar; todo se exporta a Excel para liquidación.

type Estado = "cumplio" | "faltan" | "de_mas" | "sin_fichaje" | "sin_guardia" | "falta_salida" | "pasiva";
type Fila = {
  fecha: string;
  estado: Estado;
  guardia: { id: number; sector: string; modalidad: string; inicio: string; fin: string; fechaFin: string; minutos: number } | null;
  reloj: { entrada: string | null; salida: string | null; minutos: number; fichajes: number; salidaOtroDia: boolean } | null;
  faltaMin: number;
  extraMin: number;
  fueraMin: number;
  detalle: string;
  justificada: boolean;
  justificacion: { nota: string; por: string; at: string } | null;
};
type Totales = { programadas: number; fichadas: number; faltaMin: number; extraMin: number; fueraMin: number; dias: number; cumplidos: number; conFalta: number; conExtra: number; sinFichaje: number; sinGuardia: number; faltaSalida: number; pasivas: number };
type Persona = { profesionalId: number; nombre: string; legajo: string; tieneFichajes: boolean; filas: Fila[]; totales: Totales };
type Importacion = { id: number; archivo: string; area: string; desde: string; hasta: string; personas: number; fichajes: number; importadoPor: string; createdAt: string };
type Datos = {
  mes: string;
  desde: string;
  hasta: string;
  toleranciaMin: number;
  personas: Persona[];
  totales: Totales;
  sinVincular: { legajo: string; nombre: string; fichajes: number; sugerido: number | null }[];
  profesionales: { id: number; name: string; legajo: string }[];
  meses: string[];
  importaciones: Importacion[];
};

const ESTADO: Record<Estado, { label: string; bg: string; fg: string; borde: string }> = {
  cumplio: { label: "Cumplió", bg: "#dcf3dc", fg: "#155c15", borde: "#a9dca9" },
  faltan: { label: "Faltan horas", bg: "#fde2e2", fg: "#8f1d1d", borde: "#f0b4b4" },
  de_mas: { label: "Horas de más", bg: "#e2edfb", fg: "#1d4f91", borde: "#b5cdee" },
  sin_fichaje: { label: "Sin fichaje", bg: "#2b2b2b", fg: "#fff", borde: "#2b2b2b" },
  sin_guardia: { label: "Fichó sin guardia", bg: "#fdf0d5", fg: "#7a4a06", borde: "#efd28f" },
  falta_salida: { label: "Falta fichar salida", bg: "#fdf0d5", fg: "#7a4a06", borde: "#efd28f" },
  pasiva: { label: "Pasiva", bg: "transparent", fg: "hsl(var(--muted-foreground))", borde: "hsl(var(--border))" },
};
type Filtro = "todas" | "diferencias" | "faltan" | "de_mas" | "sin_fichaje" | "sin_guardia" | "falta_salida";
const FILTROS: { value: Filtro; label: string }[] = [
  { value: "diferencias", label: "Con diferencias" },
  { value: "faltan", label: "Faltan horas" },
  { value: "de_mas", label: "Horas de más" },
  { value: "sin_fichaje", label: "Sin fichaje" },
  { value: "sin_guardia", label: "Fichó sin guardia" },
  { value: "falta_salida", label: "Falta salida" },
  { value: "todas", label: "Todo" },
];
const MESES_L = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const DIAS_L = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];

const hhmm = (min: number) => `${Math.floor(Math.abs(min) / 60)}:${String(Math.round(Math.abs(min) % 60)).padStart(2, "0")}`;
const conSigno = (min: number) => (min === 0 ? "0:00" : `${min > 0 ? "+" : "−"}${hhmm(min)}`);
const mesLabel = (m: string) => `${MESES_L[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
const diaLabel = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return `${DIAS_L[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${d}/${m}`;
};
const conDiferencia = (f: Fila) => !f.justificada && f.estado !== "cumplio" && f.estado !== "pasiva";
const pasaFiltro = (f: Fila, filtro: Filtro) => (filtro === "todas" ? true : filtro === "diferencias" ? conDiferencia(f) : f.estado === filtro && !f.justificada);

async function api<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const r = await fetch(`/api${path}`, {
    method: init?.method ?? "GET",
    credentials: "include",
    headers: init?.body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  if (r.status === 204) return undefined as T;
  const b = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((b as { message?: string }).message || `Error ${r.status}`);
  return b as T;
}

export function EstadoChip({ estado, justificada }: { estado: Estado; justificada?: boolean }) {
  const m = ESTADO[estado];
  return (
    <span style={{ display: "inline-flex", gap: 4, alignItems: "center", flexWrap: "wrap" }}>
      <Pill style={{ background: m.bg, color: m.fg, borderColor: m.borde, textDecoration: justificada ? "line-through" : undefined }}>{m.label}</Pill>
      {justificada && <Pill style={{ background: "#e7e3fb", color: "#3f2f8f", borderColor: "#c9c0f0" }}>Justificado</Pill>}
    </span>
  );
}

export default function ControlHorario({ puede }: { puede: { importar: boolean; justificar: boolean } }) {
  const [mes, setMes] = useState(() => new Date().toISOString().slice(0, 7));
  const [datos, setDatos] = useState<Datos | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filtro, setFiltro] = useState<Filtro>("diferencias");
  const [q, setQ] = useState("");
  const [sector, setSector] = useState("");
  const [abiertos, setAbiertos] = useState<Set<number>>(new Set());
  const [importar, setImportar] = useState(false);
  const [justificar, setJustificar] = useState<{ p: Persona; f: Fila } | null>(null);
  const [verHistorial, setVerHistorial] = useState(false);

  const cargar = useCallback(async () => {
    try {
      setDatos(await api<Datos>(`/control-horario?mes=${mes}`));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [mes]);
  useEffect(() => {
    setDatos(null);
    void cargar();
  }, [cargar]);

  const sectores = useMemo(() => [...new Set((datos?.personas ?? []).flatMap((p) => p.filas.map((f) => f.guardia?.sector ?? "")).filter(Boolean))].sort(), [datos]);
  const personas = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (datos?.personas ?? [])
      .filter((p) => !t || p.nombre.toLowerCase().includes(t) || p.legajo.includes(t))
      .map((p) => ({ ...p, visibles: p.filas.filter((f) => pasaFiltro(f, filtro) && (!sector || f.guardia?.sector === sector)) }))
      .filter((p) => filtro === "todas" ? (!sector || p.visibles.length > 0) : p.visibles.length > 0);
  }, [datos, q, filtro, sector]);

  const toggle = (id: number) => setAbiertos((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return n;
  });

  const exportar = async () => {
    if (!datos) return;
    const XLSX = await import("xlsx");
    const wb = XLSX.utils.book_new();
    const resumen = datos.personas.map((p) => ({
      Legajo: p.legajo,
      Profesional: p.nombre,
      "Horas de guardia": hhmm(p.totales.programadas),
      "Horas fichadas": hhmm(p.totales.fichadas),
      Diferencia: conSigno(p.totales.fichadas - p.totales.programadas),
      "Horas faltantes": hhmm(p.totales.faltaMin),
      "Horas de más": hhmm(p.totales.extraMin),
      "Horas fichadas sin guardia cargada": hhmm(p.totales.fueraMin),
      "Días con guardia o fichaje": p.totales.dias,
      Cumplidos: p.totales.cumplidos,
      "Con faltante": p.totales.conFalta,
      "Con horas de más": p.totales.conExtra,
      "Sin fichaje": p.totales.sinFichaje,
      "Fichó sin guardia": p.totales.sinGuardia,
      "Falta salida": p.totales.faltaSalida,
      "Guardias pasivas": p.totales.pasivas,
      Justificados: p.filas.filter((f) => f.justificada).length,
    }));
    const detalle = datos.personas.flatMap((p) =>
      p.filas.map((f) => ({
        Legajo: p.legajo,
        Profesional: p.nombre,
        Fecha: f.fecha.split("-").reverse().join("/"),
        Sector: f.guardia?.sector ?? "",
        Modalidad: f.guardia?.modalidad ?? "",
        "Guardia desde": f.guardia?.inicio ?? "",
        "Guardia hasta": f.guardia ? `${f.guardia.fin}${f.guardia.fechaFin !== f.fecha ? " (día sig.)" : ""}` : "",
        "Horas de guardia": f.guardia ? hhmm(f.guardia.minutos) : "",
        "Reloj entrada": f.reloj?.entrada ?? "",
        "Reloj salida": f.reloj?.salida ? `${f.reloj.salida}${f.reloj.salidaOtroDia ? " (otro día)" : ""}` : "",
        "Horas fichadas": f.reloj ? hhmm(f.reloj.minutos) : "",
        Resultado: ESTADO[f.estado].label,
        "Horas faltantes": f.faltaMin ? hhmm(f.faltaMin) : "",
        "Horas de más": f.extraMin ? hhmm(f.extraMin) : "",
        "Horas sin guardia cargada": f.fueraMin ? hhmm(f.fueraMin) : "",
        Detalle: f.detalle,
        Justificación: f.justificacion ? `${f.justificacion.nota} (${f.justificacion.por})` : "",
      })),
    );
    const info = [
      { Dato: "Mes", Valor: mesLabel(datos.mes) },
      { Dato: "Período", Valor: `${datos.desde.split("-").reverse().join("/")} al ${datos.hasta.split("-").reverse().join("/")}` },
      { Dato: "Tolerancia", Valor: `${datos.toleranciaMin} minutos` },
      { Dato: "Horas de guardia", Valor: hhmm(datos.totales.programadas) },
      { Dato: "Horas fichadas", Valor: hhmm(datos.totales.fichadas) },
      { Dato: "Horas faltantes (sin justificar)", Valor: hhmm(datos.totales.faltaMin) },
      { Dato: "Horas de más (sin justificar)", Valor: hhmm(datos.totales.extraMin) },
      { Dato: "Horas fichadas sin guardia cargada", Valor: hhmm(datos.totales.fueraMin) },
      { Dato: "Guardias pasivas", Valor: "No se controlan (de llamada)" },
      { Dato: "Archivos del reloj", Valor: datos.importaciones.map((i) => `${i.archivo || "sin nombre"} (${i.desde.split("-").reverse().join("/")}–${i.hasta.split("-").reverse().join("/")})`).join(" · ") },
      { Dato: "Exportado", Valor: new Date().toLocaleString("es-AR") },
    ];
    const hoja = (rows: Record<string, unknown>[], nombre: string) => {
      const ws = XLSX.utils.json_to_sheet(rows.length ? rows : [{ "": "Sin datos" }]);
      ws["!cols"] = Object.keys(rows[0] ?? { a: 1 }).map((k) => ({ wch: Math.max(10, Math.min(45, k.length + 4)) }));
      XLSX.utils.book_append_sheet(wb, ws, nombre);
    };
    hoja(resumen, "Resumen por persona");
    hoja(detalle, "Detalle por día");
    if (datos.sinVincular.length) hoja(datos.sinVincular.map((s) => ({ Legajo: s.legajo, "Nombre en el reloj": s.nombre, Fichajes: s.fichajes })), "Reloj sin vincular");
    hoja(info, "Información");
    XLSX.writeFile(wb, `control-horario-${datos.mes}.xlsx`, { compression: true });
  };

  const cambiarTolerancia = async () => {
    if (!datos) return;
    const v = window.prompt("Tolerancia en minutos (llegar o irse hasta estos minutos antes o después no cuenta como diferencia):", String(datos.toleranciaMin));
    if (v == null) return;
    try {
      await api("/control-horario/config", { method: "PUT", body: { toleranciaMin: Number(v) } });
      avisar("Tolerancia guardada.");
      void cargar();
    } catch (e) {
      avisar((e as Error).message, "error");
    }
  };

  const borrarImportacion = async (i: Importacion) => {
    if (!(await confirmar({ titulo: `¿Borrar el archivo «${i.archivo || "sin nombre"}»?`, mensaje: "Se borran sus fichajes de ese período. Las guardias no se tocan. Podés volver a importarlo.", accion: "Borrar", peligro: true }))) return;
    try {
      await api(`/control-horario/importaciones/${i.id}`, { method: "DELETE" });
      avisar("Archivo borrado.");
      void cargar();
    } catch (e) {
      avisar((e as Error).message, "error");
    }
  };

  const t = datos?.totales;
  const mesesHist = [...new Set([mes, ...(datos?.meses ?? [])])].sort().reverse();

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div className="card" style={{ padding: 16, borderRadius: 14, display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "flex-end", justifyContent: "space-between" }}>
          <div>
            <div className="section-kicker">Control horario · para liquidación</div>
            <h2 className="section-title" style={{ marginTop: 4, textTransform: "capitalize" }}>{mesLabel(mes)}</h2>
            <div style={S.small}>Horas de guardia cargadas contra el reloj de fichaje. Tolerancia: {datos?.toleranciaMin ?? "…"} min. Las guardias pasivas no se controlan.</div>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
              <span style={S.label}>Mes</span>
              <input type="month" value={mes} onChange={(e) => e.target.value && setMes(e.target.value)} />
            </label>
            {puede.importar && (
              <button type="button" className="btn btn-primary" onClick={() => setImportar(true)}>
                <Upload size={15} /> Importar Excel del reloj
              </button>
            )}
            <button type="button" className="btn btn-quiet" onClick={() => void exportar()} disabled={!datos?.personas.length}>
              <FileSpreadsheet size={15} /> Exportar a Excel
            </button>
            {puede.importar && (
              <button type="button" className="btn btn-quiet" onClick={() => void cambiarTolerancia()} title="Cambiar la tolerancia">
                <Settings2 size={15} /> Tolerancia
              </button>
            )}
          </div>
        </div>
        {mesesHist.length > 1 && (
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
            <span style={{ ...S.small, display: "inline-flex", gap: 4, alignItems: "center" }}><History size={13} /> Meses con fichajes:</span>
            {mesesHist.map((m) => (
              <button key={m} type="button" className={`ch-mes${m === mes ? " on" : ""}`} onClick={() => setMes(m)}>{mesLabel(m)}</button>
            ))}
          </div>
        )}
      </div>

      {error && <div className="form-error">{error}</div>}
      {!datos && !error && <div className="skeleton" style={{ height: 200 }} />}

      {datos && datos.sinVincular.length > 0 && <SinVincular datos={datos} puede={puede.importar} onListo={() => void cargar()} />}

      {datos && t && (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10 }}>
            <Kpi label="Horas de guardia" valor={hhmm(t.programadas)} nota={`${t.dias} días con guardia o fichaje`} />
            <Kpi label="Horas fichadas" valor={hhmm(t.fichadas)} nota={`Diferencia ${conSigno(t.fichadas - t.programadas)}`} />
            <Kpi label="Horas faltantes" valor={hhmm(t.faltaMin)} nota={`${t.conFalta} días con faltante`} tono={t.faltaMin ? "alerta" : "ok"} onClick={() => setFiltro("faltan")} />
            <Kpi label="Horas de más" valor={hhmm(t.extraMin)} nota={`${t.conExtra} días`} onClick={() => setFiltro("de_mas")} />
            <Kpi label="Sin fichaje" valor={t.sinFichaje} nota="Guardias sin fichar" tono={t.sinFichaje ? "alerta" : undefined} onClick={() => setFiltro("sin_fichaje")} />
            <Kpi label="Fichó sin guardia" valor={t.sinGuardia} nota={`${hhmm(t.fueraMin)} h sin guardia cargada · ${t.faltaSalida} sin salida`} onClick={() => setFiltro("sin_guardia")} />
          </div>

          <section className="card" style={{ padding: 16, borderRadius: 14, display: "flex", flexDirection: "column", gap: 12 }}>
            <SegControl value={filtro} onChange={setFiltro} label="Qué mostrar" opciones={FILTROS} />
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
              <div style={{ position: "relative", flex: "1 1 240px", maxWidth: 340 }}>
                <Search size={15} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", opacity: 0.5 }} />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar profesional o legajo" style={{ paddingLeft: 32, width: "100%" }} aria-label="Buscar profesional" />
              </div>
              <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                <span style={S.label}>Sector</span>
                <select value={sector} onChange={(e) => setSector(e.target.value)}>
                  <option value="">Todos</option>
                  {sectores.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </label>
              {personas.length > 0 && (
                <button type="button" className="btn btn-quiet" onClick={() => setAbiertos(abiertos.size ? new Set() : new Set(personas.map((p) => p.profesionalId)))}>
                  {abiertos.size ? "Cerrar todos" : "Abrir todos"}
                </button>
              )}
            </div>

            {!datos.personas.length ? (
              <Vacio
                titulo={datos.importaciones.length ? "No hay guardias ni fichajes para comparar este mes" : "Todavía no se importó el reloj de este mes"}
                texto={puede.importar ? "Importá el Excel que se baja del reloj de fichaje: el sistema lo compara solo con las guardias cargadas." : "Cuando se importe el Excel del reloj, la comparación aparece acá."}
                accion={puede.importar ? <button type="button" className="btn btn-primary" onClick={() => setImportar(true)}><Upload size={15} /> Importar Excel del reloj</button> : undefined}
              />
            ) : !personas.length ? (
              <Vacio titulo={filtro === "diferencias" ? "Sin diferencias: todos cumplieron 🎉" : "No hay nada con este filtro"} />
            ) : (
              <div style={{ overflowX: "auto", border: "1px solid hsl(var(--border))", borderRadius: 12 }}>
                <table className="ch-tabla">
                  <thead>
                    <tr>
                      <th style={{ width: 28 }} />
                      <th>Profesional</th>
                      <th className="num">Guardia</th>
                      <th className="num">Reloj</th>
                      <th className="num">Diferencia</th>
                      <th className="num">Faltan</th>
                      <th className="num">De más</th>
                      <th>Observaciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {personas.map((p) => {
                      const abierto = abiertos.has(p.profesionalId);
                      const tt = p.totales;
                      const dif = tt.fichadas - tt.programadas;
                      const obs = [
                        tt.sinFichaje && `${tt.sinFichaje} sin fichaje`,
                        tt.sinGuardia && `${tt.sinGuardia} sin guardia (${hhmm(tt.fueraMin)} h)`,
                        tt.faltaSalida && `${tt.faltaSalida} sin salida`,
                        !p.tieneFichajes && "No figura en el reloj",
                      ].filter(Boolean);
                      return (
                        <Fragment key={p.profesionalId}>
                          <tr className="ch-persona" onClick={() => toggle(p.profesionalId)} tabIndex={0} onKeyDown={(e) => e.key === "Enter" && toggle(p.profesionalId)}>
                            <td>{abierto ? <ChevronDown size={16} /> : <ChevronRight size={16} />}</td>
                            <td>
                              <strong>{p.nombre}</strong>
                              <div style={S.small}>{p.legajo ? `Legajo ${p.legajo}` : "Sin legajo del reloj"}</div>
                            </td>
                            <td className="num">{hhmm(tt.programadas)}</td>
                            <td className="num">{hhmm(tt.fichadas)}</td>
                            <td className={`num ${dif < 0 ? "neg" : dif > 0 ? "pos" : ""}`}>{conSigno(dif)}</td>
                            <td className={`num ${tt.faltaMin ? "neg" : ""}`}>{tt.faltaMin ? hhmm(tt.faltaMin) : "—"}</td>
                            <td className={`num ${tt.extraMin ? "pos" : ""}`}>{tt.extraMin ? hhmm(tt.extraMin) : "—"}</td>
                            <td>{obs.length ? <span style={{ ...S.small, color: "#8a3b0c" }}>{obs.join(" · ")}</span> : <span style={S.small}>—</span>}</td>
                          </tr>
                          {abierto && (
                            <tr className="ch-detalle-fila">
                              <td colSpan={8}>
                                <Detalle p={p} filas={filtro === "todas" && !sector ? p.filas : p.visibles} puedeJustificar={puede.justificar} onJustificar={(f) => setJustificar({ p, f })} />
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="card" style={{ padding: 14, borderRadius: 14 }}>
            <button type="button" className="btn btn-quiet" onClick={() => setVerHistorial((v) => !v)}>
              <History size={15} /> Archivos del reloj importados para este mes ({datos.importaciones.length})
            </button>
            {verHistorial && (
              datos.importaciones.length === 0 ? (
                <div style={{ ...S.small, marginTop: 8 }}>Ninguno.</div>
              ) : (
                <ul className="ch-imports">
                  {datos.importaciones.map((i) => (
                    <li key={i.id}>
                      <div>
                        <strong>{i.archivo || "Sin nombre"}</strong>
                        <div style={S.small}>
                          {i.desde.split("-").reverse().join("/")} al {i.hasta.split("-").reverse().join("/")}{i.area ? ` · ${i.area}` : ""} · {i.personas} personas · {i.fichajes} fichajes · {i.importadoPor}, {new Date(i.createdAt).toLocaleString("es-AR")}
                        </div>
                      </div>
                      {puede.importar && (
                        <button type="button" className="btn btn-quiet" style={{ color: "#b91c1c" }} onClick={() => void borrarImportacion(i)}><Trash2 size={14} /> Borrar</button>
                      )}
                    </li>
                  ))}
                </ul>
              )
            )}
          </section>
        </>
      )}

      {importar && <ImportarModal onClose={() => setImportar(false)} onListo={(m) => { setImportar(false); if (m && m !== mes) setMes(m); else void cargar(); }} />}
      {justificar && <JustificarModal p={justificar.p} f={justificar.f} onClose={() => setJustificar(null)} onListo={() => { setJustificar(null); void cargar(); }} />}
    </div>
  );
}

function Detalle({ p, filas, puedeJustificar, onJustificar }: { p: Persona; filas: Fila[]; puedeJustificar: boolean; onJustificar: (f: Fila) => void }) {
  if (!filas.length) return <div style={S.small}>Nada para mostrar con este filtro.</div>;
  return (
    <table className="ch-dias" aria-label={`Detalle de ${p.nombre}`}>
      <thead>
        <tr>
          <th>Día</th>
          <th>Guardia (calendario)</th>
          <th>Reloj</th>
          <th>Resultado</th>
          <th>Detalle</th>
          <th />
        </tr>
      </thead>
      <tbody>
        {filas.map((f, i) => (
          <tr key={`${f.fecha}-${f.guardia?.id ?? "r"}-${i}`} className={f.justificada ? "just" : ""}>
            <td style={{ whiteSpace: "nowrap", textTransform: "capitalize" }}>{diaLabel(f.fecha)}</td>
            <td>
              {f.guardia ? (
                <>
                  <div>{f.guardia.inicio}–{f.guardia.fin}{f.guardia.fechaFin !== f.fecha ? " (+1)" : ""} <span style={S.small}>· {hhmm(f.guardia.minutos)}</span></div>
                  <div style={S.small}>{f.guardia.sector}{f.guardia.modalidad === "pasiva" ? " · pasiva" : ""}</div>
                </>
              ) : <span style={S.small}>Sin guardia cargada</span>}
            </td>
            <td>
              {f.reloj ? (
                <>
                  <div>{f.reloj.entrada ?? "—"}–{f.reloj.salida ?? <span style={{ color: "#8a3b0c" }}>sin salida</span>}{f.reloj.salidaOtroDia ? " (+1)" : ""}</div>
                  <div style={S.small}>{hhmm(f.reloj.minutos)}{f.reloj.fichajes > 1 ? ` · ${f.reloj.fichajes} fichajes` : ""}</div>
                </>
              ) : <span style={S.small}>Sin fichaje</span>}
            </td>
            <td>
              <EstadoChip estado={f.estado} justificada={f.justificada} />
              {(f.faltaMin > 0 || f.extraMin > 0) && f.estado !== "sin_fichaje" && (
                <div style={{ fontSize: 12, marginTop: 3 }}>
                  {f.faltaMin > 0 && <span className="neg">Faltan {hhmm(f.faltaMin)}</span>}
                  {f.faltaMin > 0 && f.extraMin > 0 && " · "}
                  {f.extraMin > 0 && <span className="pos">De más {hhmm(f.extraMin)}</span>}
                </div>
              )}
            </td>
            <td>
              <div style={{ fontSize: 12.5 }}>{f.detalle}</div>
              {f.justificacion && <div style={{ ...S.small, marginTop: 2 }}><MessageSquareText size={11} /> {f.justificacion.nota} — {f.justificacion.por}</div>}
            </td>
            <td style={{ textAlign: "right" }}>
              {puedeJustificar && f.estado !== "cumplio" && f.estado !== "pasiva" && (
                <button type="button" className="btn btn-quiet" style={{ fontSize: 12, padding: "4px 9px" }} onClick={() => onJustificar(f)}>
                  {f.justificada ? "Editar" : "Justificar"}
                </button>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function SinVincular({ datos, puede, onListo }: { datos: Datos; puede: boolean; onListo: () => void }) {
  // Con muchas personas (ej. gente del reloj que no hace guardias) la lista arranca plegada.
  const [ver, setVer] = useState(datos.sinVincular.length <= 3);
  const [elegidos, setElegidos] = useState<Record<string, string>>(() => Object.fromEntries(datos.sinVincular.map((s) => [s.legajo, s.sugerido ? String(s.sugerido) : ""])));
  const vincular = async (legajo: string) => {
    const id = elegidos[legajo];
    if (!id) return;
    try {
      await api("/control-horario/vincular", { method: "POST", body: { legajo, profesionalId: Number(id) } });
      avisar("Vinculado: desde ahora se reconoce solo por legajo.");
      onListo();
    } catch (e) {
      avisar((e as Error).message, "error");
    }
  };
  return (
    <div className="ch-sinvincular">
      <div style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
        <AlertTriangle size={18} style={{ flex: "0 0 auto", marginTop: 2 }} />
        <div>
          <strong>{datos.sinVincular.length === 1 ? "1 persona del reloj" : `${datos.sinVincular.length} personas del reloj`} sin vincular con un profesional</strong>
          <div style={{ fontSize: 12.5 }}>Sus fichajes no se comparan hasta vincularlas. Se hace una sola vez: después se reconocen por legajo. Si alguien del reloj no hace guardias, dejalo sin vincular.</div>
          <button type="button" className="btn btn-quiet" style={{ marginTop: 6, fontSize: 12.5 }} onClick={() => setVer((v) => !v)}>{ver ? "Ocultar la lista" : `Ver y vincular (${datos.sinVincular.length})`}</button>
        </div>
      </div>
      {ver && <ul>
        {datos.sinVincular.map((s) => (
          <li key={s.legajo}>
            <span><strong>{s.nombre}</strong> <span style={S.small}>· legajo {s.legajo} · {s.fichajes} fichajes</span></span>
            {puede ? (
              <span style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                <select value={elegidos[s.legajo] ?? ""} onChange={(e) => setElegidos({ ...elegidos, [s.legajo]: e.target.value })} aria-label={`Profesional para ${s.nombre}`}>
                  <option value="">Elegí el profesional…</option>
                  {datos.profesionales.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}{p.legajo ? ` (legajo ${p.legajo})` : ""}</option>
                  ))}
                </select>
                <button type="button" className="btn btn-primary" style={{ padding: "5px 12px" }} disabled={!elegidos[s.legajo]} onClick={() => void vincular(s.legajo)}><Link2 size={14} /> Vincular</button>
              </span>
            ) : <span style={S.small}>Lo vincula quien importa el reloj.</span>}
          </li>
        ))}
      </ul>}
    </div>
  );
}

function ImportarModal({ onClose, onListo }: { onClose: () => void; onListo: (mes?: string) => void }) {
  const [archivo, setArchivo] = useState<File | null>(null);
  const [anio, setAnio] = useState(new Date().getFullYear());
  const [lectura, setLectura] = useState<Lectura | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    if (!archivo) return;
    setLectura(null);
    setError(null);
    leerExcelReloj(archivo, anio).then(setLectura).catch((e: Error) => setError(e.message));
  }, [archivo, anio]);

  const importar = async () => {
    if (!archivo || !lectura) return;
    setOcupado(true);
    try {
      const r = await api<{ personas: number; fichajes: number; vinculadas: number; sinVincular: number }>("/control-horario/importar", {
        method: "POST",
        body: { archivo: archivo.name, area: lectura.area, desde: lectura.desde, hasta: lectura.hasta, filas: lectura.filas },
      });
      avisar(`Importado: ${r.fichajes} fichajes de ${r.personas} personas.${r.sinVincular ? ` ${r.sinVincular} sin vincular: elegí su profesional.` : ""}`);
      onListo(lectura.desde.slice(0, 7));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  return (
    <Modal
      titulo="Importar Excel del reloj de fichaje"
      onClose={onClose}
      ancho={560}
      pie={
        <>
          <button type="button" className="btn btn-quiet" onClick={onClose}>Cancelar</button>
          <button type="button" className="btn btn-primary" disabled={!lectura || ocupado} onClick={() => void importar()}>{ocupado ? "Importando…" : "Importar"}</button>
        </>
      }
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <p style={{ margin: 0, fontSize: 13.5 }}>
          Elegí el Excel tal cual se baja del reloj (Entrada / Salida / Total Hs. por día). Si ya se importó ese período, se reemplaza: volver a subirlo no duplica nada.
        </p>
        <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <span className="field-label">Archivo</span>
          <input type="file" accept=".xlsx,.xls" onChange={(e) => setArchivo(e.target.files?.[0] ?? null)} />
        </label>
        <label style={{ display: "flex", flexDirection: "column", gap: 4, maxWidth: 160 }}>
          <span className="field-label">Año del reporte</span>
          <input type="number" min={2020} max={2100} value={anio} onChange={(e) => setAnio(Number(e.target.value) || new Date().getFullYear())} />
          <span className="field-hint">El reloj pone el día y el mes («1-NOV»), sin el año.</span>
        </label>
        {error && <div className="form-error">{error}</div>}
        {archivo && !lectura && !error && <div className="skeleton" style={{ height: 60 }} />}
        {lectura && (
          <div className="ch-preview">
            <strong>Listo para importar</strong>
            <span>{lectura.personas} personas · {lectura.filas.length} fichajes · del {lectura.desde.split("-").reverse().join("/")} al {lectura.hasta.split("-").reverse().join("/")}{lectura.area ? ` · Área: ${lectura.area}` : ""}</span>
            {lectura.avisos.map((a) => <span key={a} style={{ color: "#8a3b0c" }}>{a}</span>)}
          </div>
        )}
      </div>
    </Modal>
  );
}

function JustificarModal({ p, f, onClose, onListo }: { p: Persona; f: Fila; onClose: () => void; onListo: () => void }) {
  const [nota, setNota] = useState(f.justificacion?.nota ?? "");
  const [ocupado, setOcupado] = useState(false);
  const guardar = async (texto: string) => {
    setOcupado(true);
    try {
      await api("/control-horario/justificar", { method: "PUT", body: { profesionalId: p.profesionalId, fecha: f.fecha, nota: texto } });
      avisar(texto ? "Diferencia justificada." : "Justificación quitada.");
      onListo();
    } catch (e) {
      avisar((e as Error).message, "error");
      setOcupado(false);
    }
  };
  return (
    <Modal
      titulo={`Justificar · ${p.nombre}`}
      onClose={onClose}
      ancho={520}
      pie={
        <>
          {f.justificada && <button type="button" className="btn btn-quiet" style={{ color: "#b91c1c" }} disabled={ocupado} onClick={() => void guardar("")}>Quitar justificación</button>}
          <span style={{ flex: 1 }} />
          <button type="button" className="btn btn-quiet" onClick={onClose}>Cancelar</button>
          <button type="button" className="btn btn-primary" disabled={ocupado || nota.trim().length < 3} onClick={() => void guardar(nota.trim())}>Guardar</button>
        </>
      }
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ fontSize: 13.5, textTransform: "capitalize" }}>
          {diaLabel(f.fecha)} · <EstadoChip estado={f.estado} /> <span style={{ textTransform: "none" }}>{f.detalle}</span>
        </div>
        <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <span className="field-label">Motivo (queda en el Excel para liquidación)</span>
          <textarea rows={3} value={nota} onChange={(e) => setNota(e.target.value)} maxLength={500} autoFocus placeholder="Ej.: Cambio de guardia autorizado por el jefe de servicio." />
        </label>
        <span className="field-hint">Una diferencia justificada no suma a las horas faltantes ni de más.</span>
      </div>
    </Modal>
  );
}
