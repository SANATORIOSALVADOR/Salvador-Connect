---
name: usuarios
description: Configuración → Usuarios y Sectores del Sanatorio del Salvador — ABM de usuarios, permisos por módulo con niveles (Ver / Cargar y editar / Control total), sectores a cargo, reset de contraseña. Usar al tocar Configuracion.tsx, Usuarios.tsx, routes/users.ts o los controles de permisos de lib/auth.ts.
---

# Skill — Usuarios, permisos y sectores (Configuración)

## Archivos

- UI: `apps/web/src/pages/configuracion/` (rediseño oct-2026, estilo paneles de administración de accesos):
  - `Configuracion.tsx`: armazón con menú lateral por áreas y carga de datos (`Datos`); la sección y lo abierto van en
    la dirección: `?seccion=personas|perfiles|matriz|sectores|modulos|etiquetas|apariencia|auditoria` (+ `&id=`, `&tab=`,
    `&nueva=1`, `&modulo=`). Alias viejos: `usuarios` → personas, `historial` → auditoria.
  - `Personas.tsx`: lista con filtros rápidos (sin perfil, primer acceso, por vencer…), filtro por perfil y por módulo,
    **acciones en lote** (asignar perfil, activar/desactivar); **ficha** en panel lateral con pestañas «Qué puede hacer»
    (permisos efectivos, vista previa de cambios), «Permisos», «Datos de la cuenta», «Actividad»; **alta guiada** en 3 pasos
    con credenciales para copiar y entregar. El perfil es opcional (desplegable «Partir de un perfil»).
  - `PermisosEditor.tsx`: editor en dos columnas — izquierda los módulos (agrupados como el menú) con interruptor y
    resumen; derecha el módulo elegido: «Puede entrar», **solapas** con interruptor (la principal fija) y dentro sus
    **acciones** (con requisitos), atajos (solo la principal / consultar todo / consultar y cargar / todo), sectores,
    permiso temporario y «volver a lo del perfil». No muestra niveles: el nivel que guarda la API se deduce de lo tildado
    (`conAcciones`). Dar acceso a un módulo arranca con lo mínimo (solo la solapa principal, consulta).
  - `Resumen.tsx` («Qué puede hacer»), `Perfiles.tsx` (tarjetas + editor con personas vinculadas y duplicar),
    `Matriz.tsx` (personas × módulos, exporta Excel), `Modulos.tsx`, `Sectores.tsx`, `Etiquetas.tsx`, `Auditoria.tsx`.
  - `api.ts`: tipos y lógica pura (aplicar perfil, excepciones, cuerpo del PATCH). `ui.tsx`: piezas visuales.
  `pages/Usuarios.tsx` solo re-exporta Configuración (la ruta `/usuarios` sigue funcionando).
- **Módulos desactivados** (Configuración → Módulos): `app_settings["modulos"] = { desactivados }`, `lib/modulos.ts`,
  `routes/modulos.ts` (`GET /api/modulos`, `PUT /api/modulos/:key {activo}` superadmin; queda en la auditoría como `modulo`).
  `getUserWithPermissions` quita esos módulos a todos salvo superadmin (menú, API, avisos); los permisos guardados no se tocan.
  Inicio no se puede desactivar.
- API: `apps/api/src/routes/users.ts` (todo requiere `superadmin`), `routes/sectores.ts`.
- Permisos: `apps/api/src/lib/auth.ts` → `PERMISSION_MODULES`, `requireModuleAccess`, `requireLevel`, `hasLevel`.
- Tablas: `users`, `user_modules (user_id, module_key, level)`, `user_sectors`.

## Modelo

- Tipo de cuenta: `superadmin` (todo + administra usuarios y sectores) o `usuario`.
- Usuario: un nivel por módulo. Sin fila = sin acceso.

| Nivel | API | Ejemplos |
|-------|-----|----------|
| `ver` | GET | ver listados, calendario, estadísticas, exportar |
| `editar` (Cargar y editar) | POST / PUT / PATCH | crear, modificar, marcar cumplido, copiar guardias |
| `total` (Control total) | DELETE + acciones de configuración | eliminar, generar vencimientos fiscales, horarios de sectores y profesionales de Guardias |

- `dashboard` y `liquidacion` solo admiten `ver` (un nivel mayor se recorta).
- Filas viejas sin `level`: rol `responsable`/`nivel2`/`nivel3` → `total`; resto → `ver`.
- **Alcance por módulo** (solo módulos con sectores: `SECTOR_MODULES` = guardias, inventario, instructivos):
  `todos` | `carga` (ve todo, carga / modifica / elimina en sus sectores) | `sector` (ve y trabaja solo en sus sectores).
  Columnas `user_modules.alcance` y `user_modules.sector_ids` (migración `0006`). Sin sectores elegidos = `todos`.
  La API acepta `scopes: { modulo: { alcance, sectorIds } }`; por compatibilidad, `sectorIds: [..]` = `carga` en cada módulo con sectores.
  `user_sectors` queda solo como referencia (unión de todos los sectores a cargo).
- Helpers en `lib/auth.ts`: `visibleSectorIds` (qué ve; null = todo), `ownSectorIds` (dónde trabaja / "lo suyo"),
  `canSeeSector`, `canWriteSector`. Cualquier endpoint que devuelva datos con sector tiene que filtrar con `visibleSectorIds`
  (hoy: guardias, config, auditoría, profesionales/lista, Inicio, notificaciones, gráficos, actividad, buscador).
- No se puede eliminar un sector que está a cargo de alguien (409): si no, esa persona pasaría a ver todos.
- Las descripciones de cada nivel por módulo están en `MODULES` de `Configuracion.tsx`;
  si cambia un control en la API, actualizar ese texto.

## Reglas de seguridad (API)

- No podés desactivarte, quitarte superadmin ni eliminarte.
- No se puede dejar el sistema sin un superadmin activo.
- Desactivar o resetear clave cierra las sesiones del usuario.
- Eliminar un usuario con registros cargados devuelve 409: desactivarlo.

## Importar sectores

- Configuración → Sectores → «Importar desde Excel» (`pages/shared/ImportarSectores.tsx`, SheetJS): columna SECTOR (o Nombre /
  Área / Servicio) obligatoria y ABREVIATURA (o Sigla / Código) opcional; sin encabezados se usa la 1ª columna.
- `POST /api/sectores/importar { filas: [{ nombre, abreviatura?, fila }], simular }` (superadmin): se crean activos y sin participar de
  Guardias; los que ya existen (sin tildes ni mayúsculas) o repetidos en el archivo se omiten. Abreviatura vacía o ya usada →
  `abreviar()` (iniciales o 3 letras, con número si se repite). También en el alta / edición manual. Nombre repetido en el alta → 409.

## Sectores y Guardias

Regla: **crear** sectores y etiquetas = solo superadmin, desde Configuración. Lo que se hace dentro de cada módulo
depende del nivel del usuario en ese módulo (y de sus sectores a cargo).

- En el formulario de sector: "Participa de Guardias Médicas" + horario requerido (`CoberturaEditor`, en
  `pages/guardias/compartido.tsx`). Se guarda con `PUT /api/guardias/config/:sectorId`
  (`requireLevel("guardias", "total")` + sectores a cargo: también lo usa Guardias → Configuración).
- Etiquetas: tabla `guardia_etiquetas` (migración `0005`). API `GET /api/guardias/etiquetas` (cualquiera con Guardias),
  `POST / PATCH / DELETE` solo superadmin. Renombrar o cambiar el color actualiza `guardias.tag_label/tag_color`;
  eliminar solo si ninguna guardia la usa (409 → desactivar).

## Acciones concretas

- Catálogo en `apps/api/src/lib/acciones.ts` (y `apps/web/src/lib/permisos.ts → ACCIONES` con los textos). Cada acción tiene el
  nivel desde el que viene "de fábrica". `accionesDeNivel(mod, nivel)` = el atajo.
- Se guardan solo si difieren del nivel: `user_modules.acciones` (null = las del nivel) y `perfiles.acciones` ({mod: [...]}).
  `efectivos()` devuelve `acciones` y la sesión (`AuthUser.acciones`, `/auth/me`) también.
- API: `can(user, mod, accion)` y `requireAccion(mod, accion)`. Guardias y Administración controlan cada ruta de escritura
  con su acción (router con `requireModuleAccess(mod, { porRuta: true })`). Inventario / Instructivos: por método (cargar / eliminar).
- Pantallas: Guardias usa `acciones.guardias`; Administración arma `Permisos` (editar = cargar, cumplir, verificar,
  recurrentes, contactos, eliminar, calendario) en `Administracion.tsx → permisosDe`.
- Estadísticas y exportar se controlan en pantalla (los datos son los mismos del calendario).

## Vencimientos e historial

- `users.acceso_hasta`: desde el día siguiente no entra (login 403 `codigo: "acceso_vencido"`; la sesión deja de valer).
- `user_modules.hasta`: permiso temporario; vencido, `efectivos()` lo ignora (con perfil vuelve a lo del perfil). Con perfil,
  solo se puede poner en excepciones. `serializeUsers` devuelve `vencimientos` (vigentes) y `vencidos`.
- Notificaciones del superadmin: cuentas y permisos que vencen en 7 días.
- `permisos_historial` (migración 0009): `registrarPermiso()` en `routes/users.ts` (alta, cambio, baja, clave, perfil_*) y
  en `routes/auth.ts` ("ver_como"). `GET /api/users/historial?userId=` (superadmin). El detalle es texto legible (" · " separa líneas).

## Perfiles y "Ver como"

- Tabla `perfiles` (nombre, descripción, `permisos` {modulo: nivel}, `alcances` {modulo: alcance}); `users.perfil_id`.
  API bajo `/api/users/perfiles` (solo superadmin). Borrar un perfil deja a cada persona con los permisos que tenía (a medida).
- Con perfil, `user_modules` guarda solo lo propio: `level='perfil'` (hereda el nivel; guarda los sectores), `'ninguno'`
  (excepción sin acceso) o un nivel / alcance distinto (excepción). `efectivos()` en `lib/auth.ts` arma el resultado.
- Con perfil que trabaja por sector, la persona TIENE que tener sectores (400 si no); sin sectores no ve nada por sector.
- La pantalla manda siempre el estado completo (`perfilId`, `permissions`, `scopes`); la API calcula las excepciones.
- "Ver como": `POST /api/auth/ver-como {userId}` (superadmin) pone la cookie `sanatorio_ver_como`; `DELETE` la saca.
  En ese modo la API trabaja como esa persona y responde 403 `codigo: "ver_como"` a todo lo que no sea consultar.
  `GET /api/auth/me` devuelve `verComo` y la web muestra la franja (`components/ver-como.tsx`).

## Menú

`apps/web/src/App.tsx` (Shell): el menú filtra por `user.modules`; "Usuarios" no aparece (vive en Configuración)
y "Configuración" solo para superadmin.

## Checklist

- [ ] Crear con permisos y sectores; copiar permisos de otro usuario
- [ ] Cada nivel bloquea lo que corresponde (pruebas en `D:\dev\_pgtest\api-test.sh`)
- [ ] El menú y los botones reflejan los permisos al volver a cargar la página
