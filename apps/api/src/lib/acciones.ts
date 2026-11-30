// Permisos de cada módulo en tres niveles: módulo → solapas → acciones dentro de cada solapa.
// - Cada solapa tiene su acción de «ver» (la de la solapa principal es "ver": sin ella no se entra al módulo).
// - Cada acción pertenece a una solapa y puede requerir otras (ej. "eliminar" del Registro requiere ver el Registro).
// - El nivel (Ver / Cargar y editar / Control total) es un atajo: marca las acciones típicas de ese nivel; a una persona
//   o perfil se le pueden sumar o quitar una por una.
// Debe coincidir con la pantalla: apps/web/src/lib/permisos.ts → SECCIONES / ACCIONES.

export type Nivel = "ver" | "editar" | "total";
export type Accion = { key: string; nivel: Nivel; seccion: string; requiere?: string[] };

export const ACCIONES: Record<string, Accion[]> = {
  dashboard: [{ key: "ver", nivel: "ver", seccion: "inicio" }],
  liquidacion: [{ key: "ver", nivel: "ver", seccion: "inicio" }],
  guardias: [
    { key: "ver", nivel: "ver", seccion: "calendario" }, // calendario y quién está de guardia (lo mínimo)
    { key: "exportar", nivel: "ver", seccion: "calendario" }, // imprimir el calendario y CSV del registro
    { key: "cargar", nivel: "editar", seccion: "carga" }, // solapa Carga nueva + modificar guardias
    { key: "registro", nivel: "ver", seccion: "registro" }, // solapa Registro: tabla del mes y búsqueda
    { key: "copiar", nivel: "editar", seccion: "registro", requiere: ["registro", "cargar"] }, // copiar semana o mes
    { key: "historial", nivel: "editar", seccion: "registro", requiere: ["registro"] }, // historial de cambios
    { key: "eliminar", nivel: "total", seccion: "registro", requiere: ["cargar"] },
    { key: "estadisticas", nivel: "ver", seccion: "estadisticas" },
    { key: "horarios", nivel: "total", seccion: "configuracion" }, // qué sectores participan y su horario requerido
    { key: "profesionales", nivel: "total", seccion: "configuracion" }, // datos de los profesionales
    // Control horario (para liquidación): guardias vs. reloj de fichaje.
    { key: "control", nivel: "total", seccion: "control" },
    { key: "control_importar", nivel: "total", seccion: "control", requiere: ["control"] }, // importar, vincular, tolerancia
    { key: "control_justificar", nivel: "total", seccion: "control", requiere: ["control"] },
  ],
  administracion: [
    { key: "ver", nivel: "ver", seccion: "resumen" }, // Resumen y Guía de uso
    { key: "ver_agenda", nivel: "ver", seccion: "agenda" }, // pagos, vencimientos y recordatorios
    { key: "ver_fiscal", nivel: "ver", seccion: "fiscal" },
    { key: "verificar", nivel: "editar", seccion: "fiscal", requiere: ["ver_fiscal"] }, // verificar fechas y crear los fiscales del mes
    { key: "ver_cheques", nivel: "ver", seccion: "cheques" },
    { key: "ver_documentos", nivel: "ver", seccion: "documentos" },
    { key: "ver_tareas", nivel: "ver", seccion: "tareas" },
    { key: "ver_recurrentes", nivel: "ver", seccion: "recurrentes" },
    { key: "recurrentes", nivel: "editar", seccion: "recurrentes", requiere: ["ver_recurrentes"] },
    { key: "ver_contactos", nivel: "ver", seccion: "contactos" },
    { key: "contactos", nivel: "editar", seccion: "contactos", requiere: ["ver_contactos"] },
    { key: "calendario", nivel: "total", seccion: "ajustes" }, // obligaciones, calendario oficial y feriados
    // En las solapas que ve (agenda, fiscal, cheques, documentos, tareas):
    { key: "cargar", nivel: "editar", seccion: "general" },
    { key: "cumplir", nivel: "editar", seccion: "general" }, // presentaciones y pagos, cumplido, reabrir, cancelar
    { key: "eliminar", nivel: "total", seccion: "general" },
    { key: "exportar", nivel: "ver", seccion: "general" }, // Excel e imprimir
  ],
  inventario: [
    { key: "ver", nivel: "ver", seccion: "equipos" },
    { key: "cargar", nivel: "editar", seccion: "equipos" }, // alta, edición y traslados
    { key: "importar", nivel: "total", seccion: "equipos", requiere: ["cargar"] },
    { key: "eliminar", nivel: "total", seccion: "equipos" }, // dar de baja y eliminar
    { key: "exportar", nivel: "ver", seccion: "equipos" },
    { key: "ver_controles", nivel: "ver", seccion: "controles" },
    { key: "configurar", nivel: "total", seccion: "controles", requiere: ["ver_controles"] }, // qué se revisa en cada tipo
    { key: "ver_fallas", nivel: "ver", seccion: "fallas" },
    { key: "controlar", nivel: "editar", seccion: "general" }, // registrar controles, fallas y reparaciones
    { key: "ver_historial", nivel: "ver", seccion: "historial" },
  ],
  cancelaciones: [
    { key: "ver", nivel: "ver", seccion: "bandeja" }, // bandeja de solicitudes y su detalle
    { key: "resolver", nivel: "editar", seccion: "bandeja" }, // analizar, aceptar o rechazar, reabrir, constancia, notas
    { key: "enviar", nivel: "editar", seccion: "bandeja", requiere: ["resolver"] }, // enviar a Central / retirarla
    { key: "eliminar", nivel: "total", seccion: "bandeja" },
    { key: "exportar", nivel: "ver", seccion: "bandeja" },
    { key: "ver_historial", nivel: "ver", seccion: "historial" },
  ],
  turnos: [
    { key: "ver", nivel: "ver", seccion: "bandeja" }, // agendas por cancelar y confirmadas
    { key: "cancelar", nivel: "editar", seccion: "bandeja" }, // confirmar la agenda cancelada, deshacer y notas
    { key: "devolver", nivel: "editar", seccion: "bandeja" }, // devolver a Cancelaciones Médicos
    { key: "exportar", nivel: "ver", seccion: "bandeja" },
    { key: "ver_historial", nivel: "ver", seccion: "historial" },
  ],
  instructivos: [
    { key: "ver", nivel: "ver", seccion: "inicio" },
    { key: "cargar", nivel: "editar", seccion: "inicio" },
    { key: "eliminar", nivel: "total", seccion: "inicio" },
  ],
};

const RANGO: Record<Nivel, number> = { ver: 1, editar: 2, total: 3 };

/** Acciones que da un nivel en un módulo (el atajo). */
export function accionesDeNivel(modulo: string, nivel: Nivel): string[] {
  return (ACCIONES[modulo] ?? []).filter((a) => RANGO[a.nivel] <= RANGO[nivel]).map((a) => a.key);
}

/** Saca las acciones que requieren otra que no está (ej. «copiar» sin «registro»). Siempre deja "ver". */
export function conRequisitos(modulo: string, lista: Iterable<string>): string[] {
  const set = new Set(lista);
  set.add("ver");
  const catalogo = ACCIONES[modulo] ?? [];
  // Varias pasadas por si un requisito cae en cadena.
  for (let cambio = true; cambio; ) {
    cambio = false;
    for (const a of catalogo) if (set.has(a.key) && a.requiere?.some((r) => !set.has(r))) (set.delete(a.key), (cambio = true));
  }
  return catalogo.map((a) => a.key).filter((k) => set.has(k));
}

/**
 * Lista pedida → lista válida y ordenada (siempre incluye "ver" y respeta los requisitos); null si coincide con la del
 * nivel (así, si el nivel cambia en un perfil, la persona lo hereda sin quedar "a medida").
 */
export function normalizarAcciones(modulo: string, nivel: Nivel, lista: unknown): string[] | null {
  if (!Array.isArray(lista)) return null;
  const out = conRequisitos(modulo, lista.map(String));
  const base = accionesDeNivel(modulo, nivel);
  return out.length === base.length && out.every((k, i) => k === base[i]) ? null : out;
}
