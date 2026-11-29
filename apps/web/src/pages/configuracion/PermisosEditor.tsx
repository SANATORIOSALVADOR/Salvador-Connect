import { useState } from "react";
import { Check, ChevronRight, Lock, RotateCcw } from "lucide-react";
import { ALCANCE_AYUDA, ALCANCE_LABEL, GRUPOS, accionDef, accionesDeNivel, mismasAcciones, moduloDe, modulosDe, ordenarAcciones, seccionesDe, type Alcance, type Level } from "@/lib/permisos";
import { accionesEfectivas, esExcepcion, type Accesos, type Perfil, type Sector } from "./api";
import { CHIP_EXCEPCION, Chip, ICONO_MODULO, MUTED } from "./ui";

// Editor de permisos de una persona o perfil, pensado como en los sistemas de gestión:
//   módulo (entra o no) → solapas que ve → qué puede hacer en cada solapa (+ sectores y vencimiento).
// No muestra niveles: el nivel que guarda la API se deduce de lo tildado (las presets son solo atajos).

type Props = {
  valor: Accesos;
  onChange: (a: Accesos) => void;
  /** persona: elige sectores concretos y permisos temporarios. perfil: solo el tipo de alcance. */
  modo: "persona" | "perfil";
  /** Perfil vinculado (persona): lo distinto queda marcado como cambio sobre el perfil. */
  perfil?: Perfil | null;
  sectores: Sector[];
  desactivados: string[];
};

const RANGO: Record<Level, number> = { ver: 1, editar: 2, total: 3 };

/** Acciones que tiene hoy en el módulo (vacío = sin acceso). */
const accionesDe = (a: Accesos, mod: string): string[] => (a.permisos[mod] ? accionesEfectivas(mod, a.permisos[mod], a.acciones[mod]) : []);

/** Guarda una lista de acciones: deduce el nivel (el más alto de lo tildado) y guarda la lista si no es la típica. */
function conAcciones(a: Accesos, mod: string, lista: string[]): Accesos {
  const n: Accesos = JSON.parse(JSON.stringify(a));
  const ord = ordenarAcciones(mod, lista);
  const niveles = moduloDe(mod)?.levels ?? ["ver"];
  let nivel = ord.reduce<Level>((m, k) => {
    const l = accionDef(mod, k)?.nivel ?? "ver";
    return RANGO[l] > RANGO[m] ? l : m;
  }, "ver");
  while (!niveles.includes(nivel) && nivel !== "ver") nivel = nivel === "total" ? "editar" : "ver";
  n.permisos[mod] = nivel;
  if (mismasAcciones(ord, accionesDeNivel(mod, nivel))) delete n.acciones[mod];
  else n.acciones[mod] = ord;
  return n;
}

function sinAcceso(a: Accesos, mod: string): Accesos {
  const n: Accesos = JSON.parse(JSON.stringify(a));
  delete n.permisos[mod];
  delete n.acciones[mod];
  delete n.scopes[mod];
  delete n.vencimientos[mod];
  return n;
}

/** Resumen corto para la lista de módulos. */
function resumen(mod: string, acc: string[]): string {
  if (!acc.length) return "Sin acceso";
  const secs = seccionesDe(mod).filter((s) => s.ver);
  const vistas = secs.filter((s) => acc.includes(s.ver!));
  const escribe = acc.some((k) => (accionDef(mod, k)?.nivel ?? "ver") !== "ver");
  const solapas = secs.length > 1 ? (vistas.length === secs.length ? "Todas las solapas" : vistas.length === 1 ? `Solo «${vistas[0].label}»` : `${vistas.length} de ${secs.length} solapas`) : "Acceso";
  return `${solapas} · ${escribe ? "puede modificar" : "solo consulta"}`;
}

export function PermisosEditor({ valor, onChange, modo, perfil, sectores, desactivados }: Props) {
  const todos = GRUPOS.flatMap((g) => modulosDe(g.key));
  const [sel, setSel] = useState<string>(() => todos.find((m) => valor.permisos[m.key])?.key ?? todos[0]?.key ?? "dashboard");
  const m = moduloDe(sel)!;
  const acc = accionesDe(valor, sel);
  const on = acc.length > 0;
  const secciones = seccionesDe(sel);
  const exc = modo === "persona" && !!perfil && esExcepcion(sel, valor, perfil);
  const Icono = ICONO_MODULO[sel];
  const nombre = (k: string) => accionDef(sel, k)?.label ?? k;

  const set = (lista: string[]) => onChange(conAcciones(valor, sel, lista));
  const toggle = (k: string, v: boolean) => set(v ? [...acc, k] : acc.filter((x) => x !== k));
  const solapa = (keys: string[], ver: string, v: boolean) => set(v ? [...acc, ver] : acc.filter((x) => !keys.includes(x)));
  const presets: { label: string; ayuda: string; lista: string[] }[] = [
    { label: "Solo la solapa principal", ayuda: "Entra y consulta solo lo principal", lista: ["ver"] },
    { label: "Consultar todo", ayuda: "Todas las solapas, sin modificar", lista: accionesDeNivel(sel, "ver") },
    ...(m.levels.includes("editar") ? [{ label: "Consultar y cargar", ayuda: "Todas las solapas, carga y modifica", lista: accionesDeNivel(sel, "editar") }] : []),
    { label: "Todo", ayuda: "Todas las solapas y todas las acciones", lista: accionesDeNivel(sel, m.levels.includes("total") ? "total" : m.levels[m.levels.length - 1]) },
  ].filter((p, i, arr) => arr.findIndex((x) => mismasAcciones(ordenarAcciones(sel, x.lista), ordenarAcciones(sel, p.lista))) === i);

  const volverAlPerfil = () => {
    if (!perfil) return;
    let n = sinAcceso(valor, sel);
    if (perfil.permisos[sel]) {
      n.permisos[sel] = perfil.permisos[sel];
      if (perfil.acciones?.[sel]) n.acciones[sel] = [...perfil.acciones[sel]];
      const alc = perfil.alcances[sel];
      if (alc && alc !== "todos") n.scopes[sel] = { alcance: alc, sectorIds: valor.scopes[sel]?.sectorIds ?? [] };
    }
    onChange(n);
  };

  return (
    <div className="perm">
      <nav className="perm-lista" aria-label="Módulos">
        {GRUPOS.map((g) => (
          <div key={g.key} className="perm-grupo">
            <div className="perm-grupo-tit">{g.label}</div>
            {modulosDe(g.key).map((x) => {
              const a = accionesDe(valor, x.key);
              const I = ICONO_MODULO[x.key];
              const cambio = modo === "persona" && !!perfil && esExcepcion(x.key, valor, perfil);
              return (
                <button key={x.key} type="button" className={`perm-mod${sel === x.key ? " sel" : ""}${a.length ? " on" : ""}`} onClick={() => setSel(x.key)} aria-current={sel === x.key}>
                  <span className="perm-mod-ico" aria-hidden="true">{I && <I size={16} />}</span>
                  <span className="perm-mod-txt">
                    <strong>{x.label}{cambio && <span className="perm-punto" title="Distinto de su perfil" />}</strong>
                    <span>{resumen(x.key, a)}</span>
                  </span>
                  <span className={`perm-estado${a.length ? " on" : ""}`} aria-hidden="true">{a.length ? <Check size={12} /> : null}</span>
                  <ChevronRight size={14} className="perm-flecha" aria-hidden="true" />
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      <section className="perm-detalle" aria-label={`Permisos en ${m.label}`}>
        <header className="perm-cab">
          <span className="perm-cab-ico" aria-hidden="true">{Icono && <Icono size={20} />}</span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h3>{m.label}</h3>
            <p>{m.descripcion}</p>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 4 }}>
              {desactivados.includes(sel) && <Chip bg="hsl(var(--muted))" fg="hsl(var(--muted-foreground))" title="Desactivado en Configuración → Módulos">Módulo desactivado para todos</Chip>}
              {exc && (
                <>
                  <Chip {...CHIP_EXCEPCION} title="Distinto de lo que da su perfil">Cambiado sobre el perfil</Chip>
                  <button type="button" className="cfg-link" onClick={volverAlPerfil}><RotateCcw size={12} /> volver a lo del perfil</button>
                </>
              )}
            </div>
          </div>
          <label className="perm-switch" title={on ? "Quitar el acceso al módulo" : "Dar acceso al módulo"}>
            <input type="checkbox" role="switch" checked={on} onChange={(e) => onChange(e.target.checked ? conAcciones(valor, sel, ["ver"]) : sinAcceso(valor, sel))} />
            <span className="perm-switch-pista" aria-hidden="true" />
            <span>{on ? "Puede entrar" : "No entra"}</span>
          </label>
        </header>

        {!on ? (
          <div className="perm-vacio">
            <Lock size={20} aria-hidden="true" />
            <div>
              <strong>{modo === "perfil" ? "Este perfil" : "Esta persona"} no entra a {m.label}.</strong>
              <span>No le aparece en el menú. Activá «Puede entrar» para elegir qué solapas ve y qué puede hacer.</span>
            </div>
          </div>
        ) : (
          <>
            {secciones.length > 1 || secciones[0]?.acciones.length > 1 ? (
              <div className="perm-presets" role="group" aria-label="Atajos">
                <span style={MUTED}>Atajos:</span>
                {presets.map((p) => {
                  const igual = mismasAcciones(ordenarAcciones(sel, p.lista), acc);
                  return (
                    <button key={p.label} type="button" className={igual ? "on" : ""} title={p.ayuda} onClick={() => set(p.lista)} aria-pressed={igual}>
                      {p.label}
                    </button>
                  );
                })}
              </div>
            ) : null}

            <div className="perm-solapas">
              {secciones.map((sec) => {
                const principal = sec.ver === "ver";
                const ve = !sec.ver || acc.includes(sec.ver);
                const hijas = sec.acciones.filter((a) => a.key !== sec.ver);
                const multi = secciones.filter((s) => s.ver).length > 1;
                return (
                  <div key={sec.key} className={`perm-sol${ve ? " on" : ""}${sec.ver ? "" : " general"}`}>
                    <div className="perm-sol-cab">
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div className="perm-sol-tit">
                          {sec.ver ? (multi ? <>Solapa <strong>{sec.label}</strong></> : <strong>{nombre(sec.ver)}</strong>) : <strong>{sec.label}</strong>}
                          {principal && multi && <span className="perm-tag">Principal</span>}
                        </div>
                        {sec.ayuda && <div className="perm-sol-ayuda">{sec.ayuda}</div>}
                      </div>
                      {sec.ver && (
                        <label className={`perm-switch chico${principal ? " fijo" : ""}`} title={principal ? "Sin la solapa principal no entra al módulo: para quitarla, quitá el acceso al módulo" : undefined}>
                          <input type="checkbox" role="switch" checked={ve} disabled={principal} onChange={(e) => solapa(sec.acciones.map((a) => a.key), sec.ver!, e.target.checked)} />
                          <span className="perm-switch-pista" aria-hidden="true" />
                          <span>{ve ? "La ve" : "No la ve"}</span>
                        </label>
                      )}
                    </div>
                    {hijas.length > 0 && ve && (
                      <ul className="perm-acciones">
                        {hijas.map((a) => {
                          const tiene = acc.includes(a.key);
                          const faltan = (a.requiere ?? []).filter((r) => !acc.includes(r));
                          const bloqueada = !tiene && faltan.length > 0;
                          return (
                            <li key={a.key}>
                              <label className={`perm-accion${tiene ? " on" : ""}${bloqueada ? " bloqueada" : ""}`}>
                                <input type="checkbox" checked={tiene} disabled={bloqueada} onChange={(e) => toggle(a.key, e.target.checked)} />
                                <span>
                                  {a.label}
                                  {bloqueada && <small>Requiere: {faltan.map(nombre).join(", ")}</small>}
                                </span>
                              </label>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                    {hijas.length > 0 && !ve && <div className="perm-sol-off">No la ve: {hijas.length === 1 ? "su acción queda" : `sus ${hijas.length} acciones quedan`} sin efecto.</div>}
                  </div>
                );
              })}
            </div>

            {m.sectores && <Alcances mod={sel} label={m.label} valor={valor} onChange={onChange} modo={modo} sectores={sectores} />}

            {modo === "persona" && (!perfil || exc) && (
              <label className="cfg-temporal perm-temporal" title="Al vencer se corta solo (si es un cambio sobre su perfil, vuelve a lo del perfil)">
                <span>Permiso temporario hasta</span>
                <input
                  type="date"
                  value={valor.vencimientos[sel] ?? ""}
                  onChange={(e) => {
                    const n: Accesos = JSON.parse(JSON.stringify(valor));
                    if (e.target.value) n.vencimientos[sel] = e.target.value;
                    else delete n.vencimientos[sel];
                    onChange(n);
                  }}
                />
                <span style={MUTED}>vacío = sin vencimiento</span>
              </label>
            )}
          </>
        )}
      </section>
    </div>
  );
}

function Alcances({ mod, label, valor, onChange, modo, sectores }: { mod: string; label: string; valor: Accesos; onChange: (a: Accesos) => void; modo: "persona" | "perfil"; sectores: Sector[] }) {
  const sc = valor.scopes[mod];
  const alcance: Alcance = sc?.alcance ?? "todos";
  const set = (fn: (a: Accesos) => void) => {
    const n: Accesos = JSON.parse(JSON.stringify(valor));
    fn(n);
    onChange(n);
  };
  const elegir = (al: Alcance) =>
    set((a) => {
      if (al === "todos") delete a.scopes[mod];
      else a.scopes[mod] = { alcance: al, sectorIds: a.scopes[mod]?.sectorIds ?? [] };
    });
  const toggle = (id: number, v: boolean) =>
    set((a) => {
      const s = a.scopes[mod];
      if (!s) return;
      s.sectorIds = v ? [...new Set([...s.sectorIds, id])] : s.sectorIds.filter((x) => x !== id);
    });
  return (
    <div className="perm-bloque">
      <div className="perm-bloque-tit">Sectores</div>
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
                const sel = Boolean(sc?.sectorIds.includes(s.id));
                return (
                  <label key={s.id} className={`cfg-sector${sel ? " on" : ""}`}>
                    <input type="checkbox" checked={sel} onChange={(e) => toggle(s.id, e.target.checked)} />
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
