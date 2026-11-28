import { useMemo, useState } from "react";
import { AlarmClock, BellRing } from "lucide-react";
import { Kpi } from "../administracion/ui";
import { Alerta, Alertas, useLista, useMe } from "./Cancelaciones";
import { Central, type VistaCentral } from "./Central";
import { diasHasta, hoyLocal, puedeDe } from "./compartido";
import { DetalleModal } from "./Detalle";
import { Historial } from "./Historial";

// Medical → Central de Turnos: recibe los pedidos que Cancelaciones Médicos aceptó y envió, cancela la agenda en el
// sistema de agendas y confirma que quedó cancelada. Módulo propio («turnos»): quien solo tiene este permiso ve solo esto.

type Vista = "bandeja" | "historial";

export default function CentralTurnosPage() {
  const me = useMe();
  const puede = puedeDe(me);
  const { lista, error, cargar } = useLista("/api/turnos");
  const inicial = useMemo(() => new URLSearchParams(window.location.search), []);
  const [vista, setVista] = useState<Vista>(inicial.get("vista") === "historial" ? "historial" : "bandeja");
  const [vistaCentral, setVistaCentral] = useState<VistaCentral>(inicial.get("ver") === "confirmadas" ? "confirmadas" : "por_cancelar");
  const [urgentes, setUrgentes] = useState(inicial.get("ver") === "urgentes");
  const [abierta, setAbierta] = useState<number | null>(inicial.get("id") ? Number(inicial.get("id")) : null);

  const filas = lista?.filas ?? [];
  const porCancelar = filas.filter((s) => s.estado === "en_central");
  const nUrgentes = porCancelar.filter((s) => diasHasta(s.fechaDesde) <= 3).length;
  const confirmadas = filas.filter((s) => s.estado === "agenda_cancelada");
  const mes = hoyLocal().slice(0, 7);
  const nMes = confirmadas.filter((s) => (s.agendaCanceladaAt ?? "").slice(0, 7) === mes).length;
  const ir = (v: VistaCentral, urg = false) => {
    setVista("bandeja");
    setVistaCentral(v);
    setUrgentes(urg);
  };

  return (
    <div className="content-wrap" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <header style={{ minWidth: 0 }}>
        <div className="eyebrow">Medical / Central de Turnos</div>
        <h1 className="page-title">Central de Turnos</h1>
        <p className="page-subtitle">Agendas que Cancelaciones Médicos aceptó y envió: cancelalas en el sistema de agendas y confirmalo acá.</p>
      </header>

      {lista && (
        <Alertas>
          {porCancelar.length > 0 && (
            <Alerta tono={nUrgentes ? "alta" : "media"} icono={<BellRing size={18} />} onClick={() => ir("por_cancelar")} accion="Ver">
              <strong>{porCancelar.length === 1 ? "1 agenda pendiente de cancelar" : `${porCancelar.length} agendas pendientes de cancelar`}</strong>
              {nUrgentes ? ` · ${nUrgentes} empieza${nUrgentes === 1 ? "" : "n"} en 3 días o menos` : ""}
            </Alerta>
          )}
          {nUrgentes > 0 && (
            <Alerta tono="alta" icono={<AlarmClock size={18} />} onClick={() => ir("por_cancelar", true)} accion="Ver urgentes">
              <strong>Urgente:</strong> {nUrgentes === 1 ? "hay 1 agenda" : `hay ${nUrgentes} agendas`} que empieza{nUrgentes === 1 ? "" : "n"} pronto
            </Alerta>
          )}
        </Alertas>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 12 }}>
        <Kpi label="Por cancelar" valor={lista ? porCancelar.length : "—"} nota="Enviadas por Cancelaciones Médicos" tono={porCancelar.length ? "alerta" : "ok"} onClick={() => ir("por_cancelar")} />
        <Kpi label="Urgentes" valor={lista ? nUrgentes : "—"} nota="Empiezan en 3 días o menos" tono={nUrgentes ? "alerta" : undefined} onClick={() => ir("por_cancelar", true)} />
        <Kpi label="Confirmadas este mes" valor={lista ? nMes : "—"} nota={`${confirmadas.length} en total`} onClick={() => ir("confirmadas")} />
      </div>

      <div className="gm-tabs no-print" role="tablist" style={{ alignSelf: "flex-start", flexWrap: "wrap" }}>
        {(
          [
            ["bandeja", `Bandeja${porCancelar.length ? ` · ${porCancelar.length} por cancelar` : ""}`],
            ...(puede.historialCentral ? [["historial", "Historial"]] : []),
          ] as [Vista, string][]
        ).map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={vista === id} className={`gm-tab${vista === id ? " is-active" : ""}`} onClick={() => setVista(id)}>
            {label}
          </button>
        ))}
      </div>

      {error && <div className="form-error">{error}</div>}
      {!lista && !error && <div className="skeleton" style={{ height: 160 }} />}
      {lista && vista === "bandeja" && <Central filas={filas} puede={puede} vista={vistaCentral} setVista={setVistaCentral} urgentes={urgentes} setUrgentes={setUrgentes} onAbrir={setAbierta} onCambio={() => void cargar()} />}
      {lista && vista === "historial" && puede.historialCentral && <Historial filas={filas} exportar={puede.exportarCentral} onAbrir={setAbierta} />}

      {abierta != null && <DetalleModal id={abierta} modo="central" puede={puede} onClose={() => setAbierta(null)} onCambio={() => void cargar()} onAbrir={setAbierta} />}
    </div>
  );
}
