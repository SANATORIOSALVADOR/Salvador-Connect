import { useState } from "react";
import { ChevronDown, RotateCcw } from "lucide-react";
import { ACCIONES, ALCANCE_AYUDA, ALCANCE_LABEL, GRUPOS, LEVEL_LABEL, accionDef, accionesDeNivel, mismasAcciones, modulosDe, ordenarAcciones, seccionesDe, type Alcance, type Level } from "@/lib/permisos";
import { accionesEfectivas, esExcepcion, type Accesos, type Perfil, type Sector } from "./api";
import { CHIP_EXCEPCION, Chip, ICONO_MODULO, MUTED } from "./ui";

// Editor de accesos por módulo, agrupado como el menú (General, Operación, Medical, Próximamente).
// Lo usan la ficha de una persona y el editor de perfiles.

const NIVELES: (Level | null)[] = [null, "ver", "editar", "total"];

type Props = {
  valor: Accesos;
  onChange: (a: Accesos) => void;
  /** persona: elige sectores concretos y permisos temporarios. perfil: solo el tipo de alcance. */
  modo: "persona" | "perfil";
  /** Perfil vinculado (persona): lo distinto queda marcado como excepción. */
  perfil?: Perfil | null;
  sectores: Sector[];
  desactivados: string[];
};

export function AccesosEditor({ valor, onChange, modo, perfil, sectores, desactivados }: Props) {
  const set = (fn: (a: Accesos) => void) => {
    const a: Accesos = JSON.parse(JSON.stringify(valor));
    fn(a);
    onChange(a);
  };

  const setNivel = (mod: string, nivel: Level | null) =>
    set((a) => {
      // Cambiar el nivel vuelve a las acciones típicas de ese nivel.
      delete a.acciones[mod];
      if (nivel) a.permisos[mod] = nivel;
      else {
        delete a.permisos[mod];
        delete a.scopes[mod];
        delete a.vencimientos[mod];
      }
    });

  const volverAlPerfil = (mod: string) =>
    set((a) => {
      if (!perfil) return;
      delete a.acciones[mod];
      if (perfil.permisos[mod]) a.permisos[mod] = perfil.permisos[mod];
      else delete a.permisos[mod];
      const alc = perfil.alcances[mod];
      if (alc && alc !== "todos" && perfil.permisos[mod]) a.scopes[mod] = { alcance: alc, sectorIds: a.scopes[mod]?.sectorIds ?? [] };
      else delete a.scopes[mod];
      if (perfil.acciones?.[mod]) a.acciones[mod] = [...perfil.acciones[mod]];
      delete a.vencimientos[mod];
    });

  return (
    <div className="cfg-accesos">
      {GRUPOS.map((g) => {
        const mods = modulosDe(g.key);
        return (
          <section key={g.key} className="cfg-grupo">
            <div className="cfg-grupo-cab">
              <span>{g.label}</span>
              <span style={MUTED}>{g.ayuda}</span>
            </div>
            {mods.map((m) => {
              const nivel = valor.permisos[m.key] ?? null;
              const exc = modo === "persona" && esExcepcion(m.key, valor, perfil ?? null);
              const Icono = ICONO_MODULO[m.key];
              const off = desactivados.includes(m.key);
              return (
                <div key={m.key} className={`cfg-mod${nivel ? " con-acceso" : ""}${exc ? " excepcion" : ""}`}>
                  <div className="cfg-mod-fila">
                    <span className="cfg-mod-ico" aria-hidden="true">{Icono && <Icono size={17} />}</span>
                    <div className="cfg-mod-info">
                      <div className="cfg-mod-nombre">
                        {m.label}
                        {off && <Chip bg="hsl(var(--muted))" fg="hsl(var(--muted-foreground))" title="Desactivado en Configuración → Módulos: nadie lo ve hasta que se active">Módulo desactivado</Chip>}
                        {exc && (
                          <>
                            <Chip {...CHIP_EXCEPCION} title="Distinto de lo que da su perfil">Excepción</Chip>
                            <button type="button" className="cfg-link" onClick={() => volverAlPerfil(m.key)}>
                              <RotateCcw size={12} /> volver al perfil
                            </button>
                          </>
                        )}
                      </div>
                      <div className="cfg-mod-desc">{nivel ? m.can[nivel] : "Sin acceso: no ve el módulo en el menú."}</div>
                    </div>
                    <div className="cfg-niveles" role="radiogroup" aria-label={`${m.label}: nivel de acceso`}>
                      {NIVELES.map((l) => {
                        const disponible = l === null || m.levels.includes(l);
                        if (!disponible) return <span key={l} className="cfg-nivel-vacio" aria-hidden="true" />;
                        return (
                          <button key={l ?? "no"} type="button" role="radio" aria-checked={nivel === l} className={`cfg-nivel n-${l ?? "no"}${nivel === l ? " on" : ""}`} onClick={() => setNivel(m.key, l)}>
                            {l ? LEVEL_LABEL[l] : "Sin acceso"}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  {nivel && (m.sectores || (ACCIONES[m.key]?.length ?? 0) > 1 || modo === "persona") && (
                    <div className="cfg-mod-detalle">
                      {m.sectores && <Alcances mod={m.key} label={m.label} valor={valor} set={set} modo={modo} sectores={sectores} />}
                      {(ACCIONES[m.key]?.length ?? 0) > 1 && <Acciones mod={m.key} nivel={nivel} valor={valor.acciones[m.key]} onChange={(v) => set((a) => (v ? (a.acciones[m.key] = v) : delete a.acciones[m.key]))} />}
                      {modo === "persona" && (!perfil || exc) && (
                        <label className="cfg-temporal" title="Al vencer se corta solo (si es una excepción de un perfil, vuelve a lo del perfil)">
                          <span>Permiso temporario hasta</span>
                          <input type="date" value={valor.vencimientos[m.key] ?? ""} onChange={(e) => set((a) => (e.target.value ? (a.vencimientos[m.key] = e.target.value) : delete a.vencimientos[m.key]))} />
                          <span style={MUTED}>vacío = sin vencimiento</span>
                        </label>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </section>
        );
      })}
    </div>
  );
}

function Alcances({ mod, label, valor, set, modo, sectores }: { mod: string; label: string; valor: Accesos; set: (fn: (a: Accesos) => void) => void; modo: "persona" | "perfil"; sectores: Sector[] }) {
  const sc = valor.scopes[mod];
  const alcance: Alcance = sc?.alcance ?? "todos";
  const elegir = (al: Alcance) =>
    set((a) => {
      if (al === "todos") delete a.scopes[mod];
      else a.scopes[mod] = { alcance: al, sectorIds: a.scopes[mod]?.sectorIds ?? [] };
    });
  const toggle = (id: number, on: boolean) =>
    set((a) => {
      const s = a.scopes[mod];
      if (!s) return;
      s.sectorIds = on ? [...new Set([...s.sectorIds, id])] : s.sectorIds.filter((x) => x !== id);
    });
  return (
    <div className="cfg-bloque">
      <div className="cfg-bloque-tit">Sectores</div>
      <div className="cfg-alcances" role="radiogroup" aria-label={`${label}: sectores`}>
        {(["todos", "carga", "sector"] as Alcance[]).map((al) => (
          <button key={al} type="button" role="radio" aria-checked={alcance === al} className={alcance === al ? "on" : ""} onClick={() => elegir(al)} title={ALCANCE_AYUDA[al]}>
            <strong>{ALCANCE_LABEL[al]}</strong>
            <span>{ALCANCE_AYUDA[al]}</span>
          </button>
        ))}
      </div>
      {alcance !== "todos" &&
        (modo === "perfil" ? (
          <div style={{ ...MUTED, marginTop: 6 }}>Los sectores de cada persona se eligen en su ficha.</div>
        ) : (
          <div className="cfg-sectores">
            {sectores
              .filter((s) => s.active || sc?.sectorIds.includes(s.id))
              .map((s) => {
                const on = Boolean(sc?.sectorIds.includes(s.id));
                return (
                  <label key={s.id} className={`cfg-sector${on ? " on" : ""}`}>
                    <input type="checkbox" checked={on} onChange={(e) => toggle(s.id, e.target.checked)} />
                    {s.name}
                  </label>
                );
              })}
            {!sc?.sectorIds.length && <span className="cfg-aviso">Elegí al menos un sector: sin sectores no ve nada de este módulo.</span>}
          </div>
        ))}
    </div>
  );
}

/**
 * Permisos del módulo como árbol: cada solapa (con su casilla «ve la solapa») y debajo lo que puede hacer en ella.
 * Sin la solapa, sus acciones quedan apagadas; las que requieren otra se habilitan cuando esa está tildada.
 */
function Acciones({ mod, nivel, valor, onChange }: { mod: string; nivel: Level; valor?: string[]; onChange: (v: string[] | undefined) => void }) {
  const [abierto, setAbierto] = useState(false);
  const secciones = seccionesDe(mod);
  const lista = ACCIONES[mod] ?? [];
  const base = accionesDeNivel(mod, nivel);
  const actual = accionesEfectivas(mod, nivel, valor);
  const aMedida = !mismasAcciones(actual, base);
  const aplicar = (n: string[]) => {
    const ord = ordenarAcciones(mod, n);
    onChange(mismasAcciones(ord, base) ? undefined : ord);
  };
  const toggle = (k: string, on: boolean) => aplicar(on ? [...actual, k] : actual.filter((x) => x !== k));
  // Prender una solapa con todo lo de su nivel / apagarla con todo lo que tiene adentro.
  const solapa = (sec: (typeof secciones)[number], on: boolean) => {
    const keys = sec.acciones.map((a) => a.key);
    aplicar(on ? [...actual, sec.ver!, ...keys.filter((k) => base.includes(k))] : actual.filter((x) => !keys.includes(x)));
  };
  const vistas = secciones.filter((x) => x.ver && actual.includes(x.ver));
  const conSolapas = secciones.filter((x) => x.ver).length > 1;
  const nombre = (k: string) => accionDef(mod, k)?.label ?? k;
  return (
    <div className="cfg-bloque">
      <button type="button" className="cfg-bloque-tit cfg-plegar" onClick={() => setAbierto((v) => !v)} aria-expanded={abierto}>
        {conSolapas ? "Solapas y acciones" : "Qué puede hacer"}
        <span style={{ ...MUTED, fontWeight: 500, textTransform: "none", letterSpacing: 0 }}>
          {conSolapas ? `${vistas.length} de ${secciones.filter((x) => x.ver).length} solapas · ` : ""}
          {actual.length} de {lista.length} permisos{aMedida ? " · a medida" : ` · los típicos de «${LEVEL_LABEL[nivel]}»`}
        </span>
        {aMedida && <Chip {...CHIP_EXCEPCION}>A medida</Chip>}
        <ChevronDown size={14} style={{ transform: abierto ? "rotate(180deg)" : undefined, transition: "transform .15s" }} />
      </button>
      {!abierto && conSolapas && (
        <div className="cfg-sol-chips">
          {secciones.filter((x) => x.ver).map((x) => (
            <span key={x.key} className={actual.includes(x.ver!) ? "on" : ""}>{x.label}</span>
          ))}
        </div>
      )}
      {abierto && (
        <>
          <div className="cfg-arbol">
            {secciones.map((sec) => {
              const principal = sec.ver === "ver";
              const ve = !sec.ver || actual.includes(sec.ver);
              const hijas = sec.acciones.filter((a) => a.key !== sec.ver);
              return (
                <div key={sec.key} className={`cfg-sol${ve ? " on" : ""}${sec.ver ? "" : " sin-ver"}`}>
                  <div className="cfg-sol-cab">
                    {sec.ver ? (
                      <label className="cfg-sol-check">
                        <input type="checkbox" checked={ve} disabled={principal} onChange={(e) => solapa(sec, e.target.checked)} />
                        <span>
                          <strong>{conSolapas ? `Solapa «${sec.label}»` : sec.label}</strong>
                          {principal && conSolapas && <em>Principal: sin ella no entra al módulo</em>}
                        </span>
                      </label>
                    ) : (
                      <div className="cfg-sol-check"><span><strong>{sec.label}</strong></span></div>
                    )}
                    {sec.ayuda && <div className="cfg-sol-ayuda">{sec.ayuda}</div>}
                  </div>
                  {hijas.length > 0 && (
                    <div className="cfg-sol-acciones">
                      {hijas.map((a) => {
                        const on = actual.includes(a.key);
                        const faltan = (a.requiere ?? []).filter((r) => !actual.includes(r));
                        const bloqueada = !ve || faltan.length > 0;
                        const extra = on && !base.includes(a.key);
                        const quitada = !on && base.includes(a.key);
                        return (
                          <label key={a.key} className={`cfg-accion${on ? " on" : ""}${extra ? " extra" : ""}${quitada ? " quitada" : ""}${bloqueada && !on ? " bloqueada" : ""}`}>
                            <input type="checkbox" checked={on} disabled={bloqueada && !on} onChange={(e) => toggle(a.key, e.target.checked)} />
                            <span>
                              {a.label}
                              <small>
                                {!ve ? "Primero habilitá la solapa" : faltan.length ? `Requiere: ${faltan.map(nombre).join(", ")}` : extra ? "Agregada a mano" : quitada ? "Quitada a mano" : `Viene con «${LEVEL_LABEL[a.nivel]}»`}
                              </small>
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {aMedida && (
            <button type="button" className="cfg-link" onClick={() => onChange(undefined)} style={{ marginTop: 6 }}>
              <RotateCcw size={12} /> Volver a los típicos del nivel
            </button>
          )}
        </>
      )}
    </div>
  );
}
