---
name: cancelaciones
description: Módulos Medical → Cancelaciones Médicos y Central de Turnos del Sanatorio del Salvador — pedidos de cancelación / reprogramación de agenda de consultorio que el médico envía desde un QR (formulario público, sin usuario), con número de trámite, regla de 15 días hábiles; quien recibe los pedidos los analiza, acepta o rechaza y los envía a Central de Turnos, que cancela la agenda y lo confirma. Usar al tocar pages/cancelaciones/*, routes/cancelaciones.ts, lib/cancelaciones.ts o la tabla med_cancelaciones.
---

# Skill — Cancelaciones Médicos + Central de Turnos (grupo «Medical» del menú)

Versión digital de la «Planilla de reprogramación de agenda de consultorio — 1) Pedido de cancelación» en papel.
**Dos módulos con permisos propios** sobre la misma tabla `med_cancelaciones`:

| Módulo | Ruta web | API | Quién | Acciones |
|--------|----------|-----|-------|----------|
| `cancelaciones` — Cancelaciones Médicos | `/cancelaciones` | `/api/cancelaciones` | Quien recibe los pedidos | `ver`, `exportar` · `resolver` (editar: analizar, aceptar / rechazar, enviar a Central, reabrir / retirar, constancia, notas) · `eliminar` (total) |
| `turnos` — Central de Turnos | `/turnos` | `/api/turnos` | Personal de Central | `ver`, `exportar` · `cancelar` (editar: confirmar, deshacer, devolver, notas). Niveles: solo Ver y Cargar y editar |

Quien tiene un solo módulo ve solo ese ítem del menú. Central solo accede a solicitudes en `en_central` / `agenda_cancelada`
(otra = 404).

## Circuito (estados)

`pendiente` (Nueva) → `en_analisis` → `aceptada` (decidida, **falta enviar**) → `en_central` (enviada con **nota interna**)
→ `agenda_cancelada` (Central **confirmó**). `rechazada` / `anulada` cierran.

- Abrir una nueva en el detalle (con `resolver`) la pasa sola a `en_analisis` (`POST /:id/analisis`).
- `POST /cancelaciones/:id/resolver` {decision, respuesta} — rechazo exige motivo (lo ve el médico).
- `POST /cancelaciones/:id/enviar` {nota} — guarda `enviada_at/por/por_id` y `nota_envio` (migración 0014).
- `POST /cancelaciones/:id/reabrir` {motivo?} — desde aceptada / rechazada / en_central («retirada»); no desde agenda_cancelada.
- `POST /turnos/:id/confirmar` {nota} → agenda_cancelada (`agenda_cancelada_at/por`, `central_nota`).
- `POST /turnos/:id/deshacer` {motivo} → en_central. `POST /turnos/:id/devolver` {motivo} → en_analisis (limpia decisión y
  envío; evento `devuelta`, la tarjeta muestra «Central de Turnos la devolvió: …»).
- Notas internas: `POST /cancelaciones/:id/nota` (resolver) y `POST /turnos/:id/nota` (cancelar).
- `DELETE /cancelaciones/:id` (eliminar): borra del todo; línea en el log del servidor.
- El médico ve aceptada / en_central como «Aceptada» y agenda_cancelada como «Aceptada · agenda cancelada». Nunca ve
  notas internas, nota de envío ni observación de Central.

## Alertas

`resumenCancelaciones()` (lib) alimenta campanita (`routes/notificaciones.ts`) e Inicio:
- Cancelaciones: nuevas (alta), en análisis, aceptadas sin enviar, «Central confirmó N» (últimos 3 días).
- Central (`modulo: "turnos"`): agendas pendientes de cancelar (alta; detalle con las que empiezan en ≤ 3 días).
- Las páginas muestran las mismas alertas arriba y se refrescan solas cada minuto (`useLista`).

## Archivos web (`apps/web/src/pages/cancelaciones/`)

- `Publico.tsx` — formulario público `/cancelar-agenda` (fuera de `Protected`), consulta con número + DNI.
- `Cancelaciones.tsx` — página de quien recibe: alertas, barra de avance de 5 pasos (`Flujo`), solapas Bandeja / Historial,
  tarjetas para «Para trabajar» (nuevas, en análisis, por enviar; primero las devueltas) y tabla para el resto; QR del
  formulario. Exporta `useLista`, `useMe`, `Alertas`, `Alerta`.
- `Turnos.tsx` — página de Central: alertas, KPIs, Bandeja (por cancelar / confirmadas / todas) e Historial.
- `Decision.tsx` — `TarjetaSolicitud`, `PanelDecision` (aceptar / rechazar), `PanelEnvio` (enviar con nota),
  `eliminarSolicitud`, `devueltaPorCentral`, `accionSolicitud`.
- `Central.tsx` — bandeja de Central, `TarjetaCentral`, `NotaEnvio`, `PanelCentral` (confirmar / devolver), `PanelDeshacer`.
- `Detalle.tsx` — `DetalleModal` con `modo: "recepcion" | "central"`: avance de 5 pasos, recuadro «Próximo paso» con los
  botones del paso, datos, historial y notas; `imprimirPlanilla`.
- `Historial.tsx` — todos los eventos, filtros por tipo / persona / fechas. `compartido.tsx` — filtros, pills, `puedeDe`.
- Estilos `.canp-*` (público) y `.can-*` (personal) en `index.css`.

## Reglas del pedido

- **Anticipación**: días hábiles (sin fines de semana ni feriados) entre mañana y el día anterior al primer día a cancelar.
  Menos de **15** ⇒ excepcional, justificación obligatoria.
- Motivos `formacion` | `vacaciones` | `personales` | `licencia`; formación y licencia piden constancia en Dirección Médica
  (**no se suben archivos**).
- Número de trámite `CAN-0001` (= id). Límite por IP: 8 envíos/hora; 40 consultas cada 10 min.

## Pruebas

Sección «Medical → Cancelaciones Médicos» de `tests/api.sh` (incluye «Central de Turnos (módulo propio)»).
