// Lectura del Excel del reloj de fichaje (reporte «Entrada / Salida / Total Hs.» por día).
// Formato: fila con los días («1-NOV DOMINGO»), fila de encabezados («LEGAJO», «APELLIDO Y NOMBRE», y por cada día
// Ausencia / Entrada / Salida / Total Hs. / DÍAS TRABAJADOS) y una fila por persona.
// Los días no tienen siempre las mismas columnas (a veces hay «Feriado» o dos pares de entrada/salida), así que todo se
// ubica por el texto del encabezado, nunca por posición fija.

export type FichajeLeido = { legajo: string; nombre: string; fecha: string; entrada: string | null; salida: string | null; minutos: number | null };
export type Lectura = { filas: FichajeLeido[]; personas: number; desde: string; hasta: string; area: string; avisos: string[] };

const MESES: Record<string, number> = { ENE: 1, FEB: 2, MAR: 3, ABR: 4, MAY: 5, JUN: 6, JUL: 7, AGO: 8, SEP: 9, SET: 9, OCT: 10, NOV: 11, DIC: 12 };

const norm = (v: unknown) =>
  String(v ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/\s+/g, " ")
    .trim();

/** Celda de hora → minutos. Acepta número de Excel (fracción de día, o más de 1 día) o texto «7:30» / «28:49». */
function aMinutos(v: unknown): number | null {
  if (v == null || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) ? Math.round(v * 1440) : null;
  if (v instanceof Date) return v.getHours() * 60 + v.getMinutes();
  const m = String(v).trim().match(/^(\d{1,3}):(\d{2})(?::\d{2})?$/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}
const aHora = (min: number) => `${String(Math.floor(min / 60) % 24).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

/** «1-NOV DOMINGO» → { dia: 1, mes: 11 } */
function leerDia(v: unknown): { dia: number; mes: number } | null {
  const m = norm(v).match(/^(\d{1,2})\s*[-/ ]\s*([A-Z]{3})/);
  if (!m || !MESES[m[2]]) return null;
  return { dia: Number(m[1]), mes: MESES[m[2]] };
}

export async function leerExcelReloj(archivo: File, anio: number): Promise<Lectura> {
  const XLSX = await import("xlsx");
  const wb = XLSX.read(await archivo.arrayBuffer(), { type: "array" });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true, defval: null });
  const avisos: string[] = [];

  // Fila de encabezados: la que tiene LEGAJO; la de días es la anterior.
  const iEnc = rows.findIndex((r) => (r ?? []).some((c) => norm(c) === "LEGAJO"));
  if (iEnc < 1) throw new Error("No encuentro la fila de encabezados (LEGAJO, APELLIDO Y NOMBRE…). ¿Es el reporte del reloj?");
  const enc = rows[iEnc].map(norm);
  const diasFila = rows[iEnc - 1] ?? [];
  const cLegajo = enc.indexOf("LEGAJO");
  const cNombre = enc.findIndex((h) => h.startsWith("APELLIDO"));
  if (cNombre < 0) throw new Error("Falta la columna «APELLIDO Y NOMBRE».");

  // Bloques de días: desde la celda con el día hasta la próxima celda no vacía de esa fila.
  const inicios = diasFila.map((v, i) => (v != null && String(v).trim() ? i : -1)).filter((i) => i >= 0);
  const bloques: { fecha: string; pares: [number, number][]; total: number | null }[] = [];
  for (let k = 0; k < inicios.length; k++) {
    const d = leerDia(diasFila[inicios[k]]);
    if (!d) continue; // FERIADOS / HORAS TOTALES / DÍAS TRABAJADOS
    const fin = k + 1 < inicios.length ? inicios[k + 1] : enc.length;
    const entradas: number[] = [];
    const salidas: number[] = [];
    let total: number | null = null;
    for (let c = inicios[k]; c < fin; c++) {
      if (enc[c] === "ENTRADA") entradas.push(c);
      else if (enc[c] === "SALIDA") salidas.push(c);
      else if (enc[c].startsWith("TOTAL")) total = c;
    }
    const fecha = `${anio}-${String(d.mes).padStart(2, "0")}-${String(d.dia).padStart(2, "0")}`;
    bloques.push({ fecha, pares: entradas.map((e, i) => [e, salidas[i] ?? -1] as [number, number]), total });
  }
  if (!bloques.length) throw new Error("No encuentro los días (por ejemplo «1-NOV DOMINGO») arriba de los encabezados.");

  const filas: FichajeLeido[] = [];
  const legajos = new Set<string>();
  for (const r of rows.slice(iEnc + 1)) {
    if (!r) continue;
    const legajo = String(r[cLegajo] ?? "").trim();
    const nombre = String(r[cNombre] ?? "").replace(/\s+/g, " ").trim();
    if (!legajo || !nombre) continue;
    legajos.add(legajo);
    for (const b of bloques) {
      const total = b.total != null ? aMinutos(r[b.total]) : null;
      const pares = b.pares.map(([ce, cs]) => [aMinutos(r[ce]), cs >= 0 ? aMinutos(r[cs]) : null] as const).filter(([e, s]) => e != null || s != null);
      if (!pares.length) continue;
      for (const [e, s] of pares) {
        let minutos: number | null = null;
        // Un solo par: el total del reloj es el dato bueno (incluye las guardias de 24 h o más).
        if (pares.length === 1 && total != null && total > 0 && e != null && s != null) minutos = total;
        else if (e != null && s != null) minutos = s > e ? s - e : s + 1440 - e;
        filas.push({ legajo, nombre, fecha: b.fecha, entrada: e != null ? aHora(e) : null, salida: s != null ? aHora(s) : null, minutos });
      }
    }
  }
  if (!filas.length) throw new Error("El archivo no tiene fichajes.");

  // Área del filtro del reporte (hoja «Filtros aplicados»), si está.
  let area = "";
  const hf = wb.SheetNames.find((n) => norm(n).startsWith("FILTRO"));
  if (hf) {
    const fr = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[hf], { header: 1, defval: null });
    const a = fr.find((x) => norm(x?.[0]).startsWith("AREA"));
    if (a) area = String(a[1] ?? "").trim();
  }
  const sinSalida = filas.filter((f) => f.entrada && !f.salida).length;
  if (sinSalida) avisos.push(`${sinSalida} fichaje${sinSalida === 1 ? "" : "s"} con entrada y sin salida.`);
  const fechas = bloques.map((b) => b.fecha).sort();
  return { filas, personas: legajos.size, desde: fechas[0], hasta: fechas[fechas.length - 1], area, avisos };
}
