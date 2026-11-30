// Guardias Médicas → Control horario: compara las guardias cargadas con los fichajes del reloj.
// Lógica pura (sin base de datos) para poder probarla y reutilizarla.
//
// Reglas:
//  - Se cruzan por horario, no por día: un fichaje se asigna a la guardia con la que más se superpone (con un margen de
//    3 h antes y después), así una guardia de sábado 20 h a domingo 8 h se compara bien.
//  - Pasivas (de llamada): no se controlan; si fichó se informa como «convocado».
//  - Tolerancia: llegar o irse hasta N minutos antes/después no cuenta como hora de más ni de menos.
//  - Fichaje sin salida: «falta fichar la salida» (no se puede calcular la diferencia).

export type GuardiaCH = { id: number; profesionalId: number; fecha: string; fechaFin: string; inicio: string; fin: string; modalidad: string; sector: string };
export type FichajeCH = { id: number; profesionalId: number; fecha: string; entrada: string | null; salida: string | null; minutos: number | null };
export type Estado = "cumplio" | "faltan" | "de_mas" | "sin_fichaje" | "sin_guardia" | "falta_salida" | "pasiva";

export type FilaCH = {
  fecha: string;
  estado: Estado;
  guardia: { id: number; sector: string; modalidad: string; inicio: string; fin: string; fechaFin: string; minutos: number } | null;
  reloj: { entrada: string | null; salida: string | null; minutos: number; fichajes: number; salidaOtroDia: boolean } | null;
  faltaMin: number;
  extraMin: number;
  /** Horas fichadas sin guardia cargada (no se suman a «de más»: puede ser una guardia que faltó cargar). */
  fueraMin: number;
  /** Detalle en palabras: «llegó 25 min tarde · se fue 2:00 antes». */
  detalle: string;
};

export type TotalesCH = {
  programadas: number;
  /** Horas fichadas dentro de guardias (las fichadas sin guardia van en fueraMin). */
  fichadas: number;
  faltaMin: number;
  extraMin: number;
  fueraMin: number;
  dias: number;
  cumplidos: number;
  conFalta: number;
  conExtra: number;
  sinFichaje: number;
  sinGuardia: number;
  faltaSalida: number;
  pasivas: number;
};

const MARGEN = 180; // min antes/después de la guardia en que un fichaje todavía se le asigna

/** "2026-11-02" + "08:30" → minutos absolutos (como si fuera UTC: solo importan las diferencias). */
export function minAbs(fecha: string, hora: string): number {
  const [y, m, d] = fecha.split("-").map(Number);
  const [h, mi] = hora.split(":").map(Number);
  return Date.UTC(y, m - 1, d, h, mi) / 60000;
}

export const hhmm = (min: number): string => `${Math.floor(Math.abs(min) / 60)}:${String(Math.round(Math.abs(min) % 60)).padStart(2, "0")}`;

function rangoGuardia(g: GuardiaCH): [number, number] {
  const ini = minAbs(g.fecha, g.inicio);
  let fin = minAbs(g.fechaFin || g.fecha, g.fin);
  if (fin <= ini) fin += 24 * 60; // termina al día siguiente
  return [ini, fin];
}

/** Inicio y fin del fichaje (fin null si no fichó la salida). */
function rangoFichaje(f: FichajeCH): [number | null, number | null] {
  if (!f.entrada) return [null, null];
  const ini = minAbs(f.fecha, f.entrada);
  if (f.minutos != null && f.minutos > 0) return [ini, ini + f.minutos];
  if (f.salida) {
    let fin = minAbs(f.fecha, f.salida);
    if (fin <= ini) fin += 24 * 60;
    return [ini, fin];
  }
  return [ini, null];
}

const superposicion = (a0: number, a1: number, b0: number, b1: number) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));

/** Compara las guardias y fichajes de UNA persona. */
export function compararPersona(guardias: GuardiaCH[], fichajes: FichajeCH[], toleranciaMin: number): { filas: FilaCH[]; totales: TotalesCH } {
  const gs = guardias.map((g) => ({ g, r: rangoGuardia(g), asignados: [] as { f: FichajeCH; r: [number, number | null] }[] }));
  const sueltos: { f: FichajeCH; r: [number | null, number | null] }[] = [];

  for (const f of fichajes) {
    const r = rangoFichaje(f);
    if (r[0] == null) {
      sueltos.push({ f, r });
      continue;
    }
    const f0 = r[0];
    const f1 = r[1] ?? r[0] + 1;
    // Mejor superposición; ante empate, la guardia activa.
    let mejor: (typeof gs)[number] | null = null;
    let mejorSup = 0;
    for (const x of gs) {
      // La entrada tiene que caer cerca del inicio de la guardia o dentro de ella (así un fichaje de 24 h del día
      // anterior no se le asigna a la guardia del día siguiente).
      if (f0 < x.r[0] - MARGEN || f0 >= x.r[1]) continue;
      const sup = superposicion(f0, f1, x.r[0] - MARGEN, x.r[1] + MARGEN);
      const preferida = sup > mejorSup || (sup > 0 && sup === mejorSup && x.g.modalidad !== "pasiva" && mejor?.g.modalidad === "pasiva");
      if (preferida) {
        mejor = x;
        mejorSup = sup;
      }
    }
    if (mejor) mejor.asignados.push({ f, r: [f0, r[1]] });
    else sueltos.push({ f, r });
  }

  const filas: FilaCH[] = [];
  for (const { g, r, asignados } of gs) {
    const minutosG = r[1] - r[0];
    const guardia = { id: g.id, sector: g.sector, modalidad: g.modalidad, inicio: g.inicio, fin: g.fin, fechaFin: g.fechaFin || g.fecha, minutos: minutosG };
    asignados.sort((a, b) => a.r[0] - b.r[0]);
    const fichadas = asignados.reduce((s, a) => s + (a.r[1] != null ? a.r[1] - a.r[0] : 0), 0);
    const salidaFin = asignados.every((a) => a.r[1] != null) ? Math.max(...asignados.map((a) => a.r[1] as number)) : null;
    const reloj = asignados.length
      ? {
          entrada: asignados[0].f.entrada,
          salida: salidaFin != null ? hora(salidaFin) : null,
          minutos: fichadas,
          fichajes: asignados.length,
          salidaOtroDia: salidaFin != null && Math.floor(salidaFin / 1440) !== Math.floor(asignados[0].r[0] / 1440),
        }
      : null;

    if (g.modalidad === "pasiva") {
      filas.push({ fecha: g.fecha, estado: "pasiva", guardia, reloj, faltaMin: 0, extraMin: 0, fueraMin: 0, detalle: reloj ? `Pasiva: fue convocado y fichó ${hhmm(fichadas)}` : "Pasiva (de llamada): no ficha" });
      continue;
    }
    if (!asignados.length) {
      filas.push({ fecha: g.fecha, estado: "sin_fichaje", guardia, reloj: null, faltaMin: minutosG, extraMin: 0, fueraMin: 0, detalle: "No hay fichaje para esta guardia" });
      continue;
    }
    const entrada = asignados[0].r[0];
    const tarde = entrada - r[0];
    const partes: string[] = [];
    let falta = 0;
    let extra = 0;
    if (tarde > toleranciaMin) (falta += tarde, partes.push(`llegó ${hhmm(tarde)} tarde`));
    else if (-tarde > toleranciaMin) (extra += -tarde, partes.push(`entró ${hhmm(-tarde)} antes`));
    if (salidaFin == null) {
      filas.push({ fecha: g.fecha, estado: "falta_salida", guardia, reloj, faltaMin: 0, extraMin: 0, fueraMin: 0, detalle: ["Falta fichar la salida (no se puede calcular)", ...partes].join(" · ") });
      continue;
    }
    // Se fue y volvió dentro de la guardia: el hueco cuenta como faltante.
    for (let i = 1; i < asignados.length; i++) {
      const hueco = asignados[i].r[0] - (asignados[i - 1].r[1] as number);
      if (hueco > toleranciaMin) (falta += hueco, partes.push(`salió ${hhmm(hueco)} en el medio`));
    }
    const antes = r[1] - salidaFin;
    if (antes > toleranciaMin) (falta += antes, partes.push(`se fue ${hhmm(antes)} antes`));
    else if (-antes > toleranciaMin) (extra += -antes, partes.push(`se quedó ${hhmm(-antes)} más`));
    const estado: Estado = falta > 0 ? "faltan" : extra > 0 ? "de_mas" : "cumplio";
    filas.push({ fecha: g.fecha, estado, guardia, reloj, faltaMin: falta, extraMin: extra, fueraMin: 0, detalle: partes.length ? partes.join(" · ") : "Dentro del horario" });
  }

  for (const { f, r } of sueltos) {
    const minutos = r[0] != null && r[1] != null ? r[1] - r[0] : 0;
    filas.push({
      fecha: f.fecha,
      estado: r[0] != null && r[1] == null ? "falta_salida" : "sin_guardia",
      guardia: null,
      reloj: { entrada: f.entrada, salida: r[1] != null ? hora(r[1]) : f.salida, minutos, fichajes: 1, salidaOtroDia: r[0] != null && r[1] != null && Math.floor(r[1] / 1440) !== Math.floor(r[0] / 1440) },
      faltaMin: 0,
      extraMin: 0,
      fueraMin: minutos,
      detalle: r[0] == null ? "Fichó solo la salida y no hay guardia" : r[1] == null ? "Fichó la entrada (sin salida) y no hay guardia cargada" : "Fichó sin guardia cargada",
    });
  }

  filas.sort((a, b) => a.fecha.localeCompare(b.fecha) || (a.guardia?.inicio ?? a.reloj?.entrada ?? "").localeCompare(b.guardia?.inicio ?? b.reloj?.entrada ?? ""));
  return { filas, totales: totalizar(filas) };
}

export function totalizar(filas: (FilaCH & { justificada?: boolean })[]): TotalesCH {
  const t: TotalesCH = { programadas: 0, fichadas: 0, faltaMin: 0, extraMin: 0, fueraMin: 0, dias: 0, cumplidos: 0, conFalta: 0, conExtra: 0, sinFichaje: 0, sinGuardia: 0, faltaSalida: 0, pasivas: 0 };
  for (const f of filas) {
    if (f.estado === "pasiva") {
      t.pasivas++;
      continue;
    }
    t.dias++;
    if (f.guardia) t.programadas += f.guardia.minutos;
    if (f.reloj && f.guardia) t.fichadas += f.reloj.minutos;
    if (f.justificada) continue; // justificada: no suma a faltantes / de más
    t.faltaMin += f.faltaMin;
    t.extraMin += f.extraMin;
    t.fueraMin += f.fueraMin;
    if (f.estado === "cumplio") t.cumplidos++;
    if (f.estado === "faltan") t.conFalta++;
    if (f.estado === "de_mas") t.conExtra++;
    if (f.estado === "sin_fichaje") t.sinFichaje++;
    if (f.estado === "sin_guardia") t.sinGuardia++;
    if (f.estado === "falta_salida") t.faltaSalida++;
  }
  return t;
}

function hora(min: number): string {
  const m = ((min % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/** Nombre comparable por palabras, sin tildes ni mayúsculas ("Aguirre Mariano" ≈ "Mariano Aguirre"). */
export function palabras(nombre: string): string[] {
  return (nombre || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 1);
}

/** Profesional que corresponde a un nombre del reloj: el único que comparte al menos 2 palabras (o todas, si tiene 1). */
export function buscarProfesional<T extends { id: number; name: string }>(nombre: string, profesionales: T[]): T | null {
  const w = new Set(palabras(nombre));
  if (!w.size) return null;
  let mejor: T | null = null;
  let mejorN = 0;
  let empate = false;
  for (const p of profesionales) {
    const pw = palabras(p.name);
    const n = pw.filter((x) => w.has(x)).length;
    const minimo = Math.min(2, w.size, pw.length);
    if (n < minimo || n === 0) continue;
    if (n > mejorN) (mejor = p, mejorN = n, empate = false);
    else if (n === mejorN) empate = true;
  }
  return empate ? null : mejor;
}
