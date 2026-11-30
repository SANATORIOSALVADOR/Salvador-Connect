// Niveles de permiso por módulo y qué permite cada uno.
// Debe coincidir con los controles de la API (apps/api/src/lib/auth.ts → PERMISSION_MODULES).

export type Level = "ver" | "editar" | "total";

export const LEVEL_LABEL: Record<Level, string> = { ver: "Ver", editar: "Cargar y editar", total: "Control total" };
export const LEVEL_COLOR: Record<Level, { bg: string; fg: string }> = {
  ver: { bg: "hsl(220 15% 92%)", fg: "hsl(220 20% 30%)" },
  editar: { bg: "hsl(215 80% 92%)", fg: "hsl(215 70% 32%)" },
  total: { bg: "hsl(155 55% 88%)", fg: "hsl(155 60% 24%)" },
};

/**
 * Alcance en módulos con sectores (debe coincidir con la API: lib/auth.ts → ALCANCES).
 *  todos: ve y trabaja en todos · carga: ve todo y trabaja en sus sectores · sector: solo sus sectores.
 */
export type Alcance = "todos" | "carga" | "sector";
export type ModuleScope = { alcance: Alcance; sectorIds: number[] };
export const ALCANCE_LABEL: Record<Alcance, string> = {
  todos: "Todos los sectores",
  carga: "Ve todo, trabaja en sus sectores",
  sector: "Solo sus sectores",
};
export const ALCANCE_AYUDA: Record<Alcance, string> = {
  todos: "Ve y trabaja con la información de todos los sectores.",
  carga: "Ve la información de todos los sectores, pero carga, modifica y elimina solo en los suyos.",
  sector: "Ve y trabaja únicamente con la información de sus sectores: el resto no le aparece.",
};

/** Qué permite cada nivel en cada módulo (debe coincidir con los controles de la API). */
/** Grupos de módulos, en el mismo orden y con los mismos nombres que el menú lateral. */
export type Grupo = "general" | "operacion" | "medical" | "proximamente";
export const GRUPOS: { key: Grupo; label: string; ayuda: string }[] = [
  { key: "general", label: "General", ayuda: "Lo que ve todo el mundo al entrar." },
  { key: "operacion", label: "Operación", ayuda: "Gestión administrativa y de equipos." },
  { key: "medical", label: "Medical", ayuda: "Todo lo relacionado a médicos: guardias y agendas." },
  { key: "proximamente", label: "Próximamente", ayuda: "Módulos en preparación." },
];

export const MODULES: { key: string; label: string; grupo: Grupo; descripcion: string; levels: Level[]; can: Partial<Record<Level, string>>; sectores?: boolean }[] = [
  { key: "dashboard", label: "Inicio", grupo: "general", descripcion: "Pantalla de inicio con lo del día según los módulos de cada persona.", levels: ["ver"], can: { ver: "Ver la pantalla de inicio con lo de su día según sus módulos." } },
  {
    key: "administracion",
    label: "Administración",
    grupo: "operacion",
    descripcion: "Agenda, control fiscal, cheques, documentos, tareas y contactos.",
    levels: ["ver", "editar", "total"],
    can: {
      ver: "Ver la agenda, el control fiscal, cheques, documentos, tareas y contactos.",
      editar: "Además: cargar y editar, registrar presentaciones y pagos, recurrentes, contactos y verificar las fechas del mes.",
      total: "Además: eliminar, el catálogo de obligaciones, el calendario oficial (fechas y prórrogas) y los feriados.",
    },
  },
  {
    key: "guardias",
    label: "Guardias Médicas",
    grupo: "medical",
    descripcion: "Calendario de guardias por sector, cobertura y productividad.",
    levels: ["ver", "editar", "total"],
    sectores: true,
    can: {
      ver: "Ver calendario, quién está de guardia ahora, registro y estadísticas; exportar CSV. Destildando acciones puede quedar solo el calendario.",
      editar: "Además: cargar y modificar guardias, copiar semana o mes, ver el historial de cambios.",
      total: "Además: eliminar guardias y configurar horarios de sectores y datos de profesionales.",
    },
  },
  {
    key: "cancelaciones",
    label: "Cancelaciones Médicos",
    grupo: "medical",
    descripcion: "Recibe los pedidos de cancelación de agenda que envían los médicos por QR: los analiza, acepta o rechaza y envía los aceptados a Central de Turnos.",
    levels: ["ver", "editar", "total"],
    can: {
      ver: "Ver las solicitudes de cancelación de agenda de los médicos.",
      editar: "Además: analizar, aceptar o rechazar y enviar a Central de Turnos con una nota interna.",
      total: "Además: eliminar solicitudes (mal cargadas o duplicadas).",
    },
  },
  {
    key: "turnos",
    label: "Central de Turnos",
    grupo: "medical",
    descripcion: "Recibe las cancelaciones aceptadas, cancela la agenda en el sistema de agendas y confirma que quedó cancelada.",
    levels: ["ver", "editar"],
    can: {
      ver: "Ver las agendas por cancelar y las ya confirmadas.",
      editar: "Además: confirmar que la agenda quedó cancelada, deshacer o devolver a Cancelaciones Médicos.",
    },
  },
  {
    key: "inventario",
    label: "Inventario",
    grupo: "operacion",
    descripcion: "Equipos por planta y sector, controles, fallas y reparaciones.",
    levels: ["ver", "editar", "total"],
    sectores: true,
    can: {
      ver: "Ver equipos, su historia y el registro de controles; exportar.",
      editar: "Además: registrar controles, fallas y reparaciones; dar de alta y editar equipos.",
      total: "Además: importar desde Excel, dar de baja / eliminar y definir qué se revisa en cada tipo de equipo.",
    },
  },
  {
    key: "instructivos",
    label: "Instructivos",
    grupo: "proximamente",
    descripcion: "Instructivos y procedimientos por área.",
    levels: ["ver", "editar", "total"],
    sectores: true,
    can: { ver: "Ver y consultar instructivos.", editar: "Además: publicar y modificar instructivos.", total: "Además: eliminar instructivos." },
  },
  { key: "liquidacion", label: "Liquidación", grupo: "proximamente", descripcion: "Seguimiento de liquidaciones.", levels: ["ver"], can: { ver: "Ver el módulo cuando esté disponible." } },
];

/**
 * Permisos de cada módulo en tres niveles: módulo → solapas → acciones (debe coincidir con la API:
 * apps/api/src/lib/acciones.ts). Cada solapa tiene su acción de «ver» (la principal es "ver": sin ella no se entra).
 * El nivel es un atajo: marca las acciones de ese nivel; a una persona o perfil se le pueden sumar o quitar.
 */
export type Seccion = { key: string; label: string; ayuda?: string; ver?: string };
export type AccionDef = { key: string; label: string; nivel: Level; seccion: string; requiere?: string[] };

export const SECCIONES: Record<string, Seccion[]> = {
  dashboard: [{ key: "inicio", label: "Inicio", ver: "ver" }],
  liquidacion: [{ key: "inicio", label: "Liquidación", ver: "ver" }],
  instructivos: [{ key: "inicio", label: "Instructivos", ver: "ver" }],
  guardias: [
    { key: "calendario", label: "Calendario", ayuda: "La solapa principal: calendario del mes y quién está de guardia ahora.", ver: "ver" },
    { key: "carga", label: "Carga nueva", ayuda: "Formulario para cargar guardias.", ver: "cargar" },
    { key: "registro", label: "Registro", ayuda: "Tabla del mes, búsqueda por profesional e historial de cambios.", ver: "registro" },
    { key: "estadisticas", label: "Estadísticas", ayuda: "Productividad: horas activas, pasivas, nocturnas y reemplazos.", ver: "estadisticas" },
    { key: "configuracion", label: "Configuración del módulo", ayuda: "Horario requerido por sector y datos de los profesionales." },
    { key: "control", label: "Control horario", ayuda: "Compara las horas de guardia con el reloj de fichaje (para liquidación). Histórico por mes.", ver: "control" },
  ],
  administracion: [
    { key: "resumen", label: "Resumen", ayuda: "La solapa principal (también la Guía de uso). Muestra solo lo de las solapas que ve.", ver: "ver" },
    { key: "agenda", label: "Agenda", ayuda: "Pagos, vencimientos y recordatorios.", ver: "ver_agenda" },
    { key: "fiscal", label: "Fiscal", ayuda: "Vencimientos de ARCA, Rentas, municipalidad y sindicatos.", ver: "ver_fiscal" },
    { key: "cheques", label: "Cheques", ver: "ver_cheques" },
    { key: "documentos", label: "Documentos", ayuda: "Contratos, habilitaciones y documentos con vencimiento.", ver: "ver_documentos" },
    { key: "tareas", label: "Tareas", ver: "ver_tareas" },
    { key: "recurrentes", label: "Recurrentes", ayuda: "Lo que se repite todos los meses y se genera solo.", ver: "ver_recurrentes" },
    { key: "contactos", label: "Contactos", ver: "ver_contactos" },
    { key: "ajustes", label: "Ajustes", ayuda: "Catálogo de obligaciones, calendario oficial y feriados.", ver: "calendario" },
    { key: "general", label: "En las solapas que ve", ayuda: "Se aplica a Agenda, Fiscal, Cheques, Documentos y Tareas, solo en las que tiene tildadas." },
  ],
  inventario: [
    { key: "equipos", label: "Equipos", ayuda: "La solapa principal: lista de equipos por planta y sector.", ver: "ver" },
    { key: "controles", label: "Controles", ayuda: "Plan de controles: vencidos y próximos.", ver: "ver_controles" },
    { key: "fallas", label: "Fallas", ayuda: "Equipos con falla o en reparación.", ver: "ver_fallas" },
    { key: "historial", label: "Historial", ayuda: "Registro de todos los controles, fallas y reparaciones.", ver: "ver_historial" },
    { key: "general", label: "En las solapas que ve", ayuda: "Desde Equipos, Controles y Fallas." },
  ],
  cancelaciones: [
    { key: "bandeja", label: "Bandeja", ayuda: "La solapa principal: los pedidos de los médicos y su detalle.", ver: "ver" },
    { key: "historial", label: "Historial", ayuda: "Todos los movimientos de todas las solicitudes.", ver: "ver_historial" },
  ],
  turnos: [
    { key: "bandeja", label: "Bandeja", ayuda: "La solapa principal: agendas por cancelar y confirmadas.", ver: "ver" },
    { key: "historial", label: "Historial", ayuda: "Todos los movimientos de las solicitudes enviadas a Central.", ver: "ver_historial" },
  ],
};

export const ACCIONES: Record<string, AccionDef[]> = {
  dashboard: [{ key: "ver", label: "Ver la pantalla de inicio", nivel: "ver", seccion: "inicio" }],
  liquidacion: [{ key: "ver", label: "Ver el módulo", nivel: "ver", seccion: "inicio" }],
  guardias: [
    { key: "ver", label: "Ver el calendario y quién está de guardia", nivel: "ver", seccion: "calendario" },
    { key: "exportar", label: "Imprimir el calendario y exportar CSV", nivel: "ver", seccion: "calendario" },
    { key: "cargar", label: "Cargar y modificar guardias", nivel: "editar", seccion: "carga" },
    { key: "registro", label: "Ver el registro del mes", nivel: "ver", seccion: "registro" },
    { key: "copiar", label: "Copiar semana o mes", nivel: "editar", seccion: "registro", requiere: ["registro", "cargar"] },
    { key: "historial", label: "Ver el historial de cambios", nivel: "editar", seccion: "registro", requiere: ["registro"] },
    { key: "eliminar", label: "Eliminar guardias", nivel: "total", seccion: "registro", requiere: ["cargar"] },
    { key: "estadisticas", label: "Ver estadísticas de productividad", nivel: "ver", seccion: "estadisticas" },
    { key: "horarios", label: "Configurar los sectores que participan y su horario", nivel: "total", seccion: "configuracion" },
    { key: "profesionales", label: "Editar datos de los profesionales", nivel: "total", seccion: "configuracion" },
    { key: "control", label: "Ver el control horario y exportarlo", nivel: "total", seccion: "control" },
    { key: "control_importar", label: "Importar el Excel del reloj, vincular personas y fijar la tolerancia", nivel: "total", seccion: "control", requiere: ["control"] },
    { key: "control_justificar", label: "Justificar diferencias", nivel: "total", seccion: "control", requiere: ["control"] },
  ],
  administracion: [
    { key: "ver", label: "Ver el resumen y la guía de uso", nivel: "ver", seccion: "resumen" },
    { key: "ver_agenda", label: "Ver la agenda", nivel: "ver", seccion: "agenda" },
    { key: "ver_fiscal", label: "Ver el control fiscal", nivel: "ver", seccion: "fiscal" },
    { key: "verificar", label: "Verificar las fechas del mes y crear los vencimientos fiscales", nivel: "editar", seccion: "fiscal", requiere: ["ver_fiscal"] },
    { key: "ver_cheques", label: "Ver los cheques", nivel: "ver", seccion: "cheques" },
    { key: "ver_documentos", label: "Ver los documentos y contratos", nivel: "ver", seccion: "documentos" },
    { key: "ver_tareas", label: "Ver las tareas", nivel: "ver", seccion: "tareas" },
    { key: "ver_recurrentes", label: "Ver los recurrentes", nivel: "ver", seccion: "recurrentes" },
    { key: "recurrentes", label: "Crear y modificar recurrentes", nivel: "editar", seccion: "recurrentes", requiere: ["ver_recurrentes"] },
    { key: "ver_contactos", label: "Ver los contactos", nivel: "ver", seccion: "contactos" },
    { key: "contactos", label: "Cargar y editar contactos", nivel: "editar", seccion: "contactos", requiere: ["ver_contactos"] },
    { key: "calendario", label: "Catálogo de obligaciones, calendario oficial y feriados", nivel: "total", seccion: "ajustes" },
    { key: "cargar", label: "Cargar y editar (vencimientos, pagos, cheques, documentos, tareas)", nivel: "editar", seccion: "general" },
    { key: "cumplir", label: "Registrar presentaciones y pagos, marcar cumplido, reabrir o cancelar", nivel: "editar", seccion: "general" },
    { key: "eliminar", label: "Eliminar ítems, recurrentes y contactos", nivel: "total", seccion: "general" },
    { key: "exportar", label: "Exportar a Excel e imprimir", nivel: "ver", seccion: "general" },
  ],
  cancelaciones: [
    { key: "ver", label: "Ver las solicitudes y su detalle", nivel: "ver", seccion: "bandeja" },
    { key: "resolver", label: "Analizar, aceptar o rechazar (constancia y notas internas)", nivel: "editar", seccion: "bandeja" },
    { key: "enviar", label: "Enviar a Central de Turnos (o retirarla)", nivel: "editar", seccion: "bandeja", requiere: ["resolver"] },
    { key: "eliminar", label: "Eliminar solicitudes mal cargadas", nivel: "total", seccion: "bandeja" },
    { key: "exportar", label: "Exportar a Excel", nivel: "ver", seccion: "bandeja" },
    { key: "ver_historial", label: "Ver el historial de movimientos", nivel: "ver", seccion: "historial" },
  ],
  turnos: [
    { key: "ver", label: "Ver las agendas por cancelar y las confirmadas", nivel: "ver", seccion: "bandeja" },
    { key: "cancelar", label: "Confirmar que la agenda quedó cancelada (y deshacer)", nivel: "editar", seccion: "bandeja" },
    { key: "devolver", label: "Devolver a Cancelaciones Médicos", nivel: "editar", seccion: "bandeja" },
    { key: "exportar", label: "Exportar a Excel", nivel: "ver", seccion: "bandeja" },
    { key: "ver_historial", label: "Ver el historial de movimientos", nivel: "ver", seccion: "historial" },
  ],
  inventario: [
    { key: "ver", label: "Ver los equipos y su historia", nivel: "ver", seccion: "equipos" },
    { key: "cargar", label: "Dar de alta, editar y trasladar equipos", nivel: "editar", seccion: "equipos" },
    { key: "importar", label: "Importar desde Excel (carga masiva)", nivel: "total", seccion: "equipos", requiere: ["cargar"] },
    { key: "eliminar", label: "Dar de baja y eliminar equipos", nivel: "total", seccion: "equipos" },
    { key: "exportar", label: "Exportar a Excel / CSV", nivel: "ver", seccion: "equipos" },
    { key: "ver_controles", label: "Ver el plan de controles", nivel: "ver", seccion: "controles" },
    { key: "configurar", label: "Definir qué se revisa en cada tipo de equipo", nivel: "total", seccion: "controles", requiere: ["ver_controles"] },
    { key: "ver_fallas", label: "Ver fallas y reparaciones", nivel: "ver", seccion: "fallas" },
    { key: "ver_historial", label: "Ver el historial de controles", nivel: "ver", seccion: "historial" },
    { key: "controlar", label: "Registrar controles, fallas y reparaciones", nivel: "editar", seccion: "general" },
  ],
  instructivos: [
    { key: "ver", label: "Ver y consultar instructivos", nivel: "ver", seccion: "inicio" },
    { key: "cargar", label: "Publicar y modificar instructivos", nivel: "editar", seccion: "inicio" },
    { key: "eliminar", label: "Eliminar instructivos", nivel: "total", seccion: "inicio" },
  ],
};

const RANGO: Record<Level, number> = { ver: 1, editar: 2, total: 3 };

/** Acciones típicas de un nivel (el atajo). */
export function accionesDeNivel(modulo: string, nivel: Level): string[] {
  return (ACCIONES[modulo] ?? []).filter((a) => RANGO[a.nivel] <= RANGO[nivel]).map((a) => a.key);
}

/** Ordena según el catálogo, siempre incluye "ver" y saca lo que no cumple sus requisitos (igual que la API). */
export function ordenarAcciones(modulo: string, lista: string[]): string[] {
  const set = new Set([...lista, "ver"]);
  const catalogo = ACCIONES[modulo] ?? [];
  for (let cambio = true; cambio; ) {
    cambio = false;
    for (const a of catalogo) if (set.has(a.key) && a.requiere?.some((r) => !set.has(r))) (set.delete(a.key), (cambio = true));
  }
  return catalogo.map((a) => a.key).filter((k) => set.has(k));
}

/** Solapas de un módulo con sus acciones. */
export function seccionesDe(modulo: string): (Seccion & { acciones: AccionDef[] })[] {
  return (SECCIONES[modulo] ?? []).map((s) => ({ ...s, acciones: (ACCIONES[modulo] ?? []).filter((a) => a.seccion === s.key) })).filter((s) => s.acciones.length);
}

export const accionDef = (modulo: string, key: string) => (ACCIONES[modulo] ?? []).find((a) => a.key === key);

export function mismasAcciones(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

/** Módulos de un grupo, en orden. */
export const modulosDe = (g: Grupo) => MODULES.filter((m) => m.grupo === g);
export const moduloDe = (key: string) => MODULES.find((m) => m.key === key);
