-- Medical → Cancelaciones Médicos / Central de Turnos (dos módulos con permisos propios).
-- Circuito: pendiente → en_analisis → aceptada (decidida) → en_central (enviada con nota interna) → agenda_cancelada
-- (Central confirma). Antes «aceptada» ya significaba «en Central»: esas filas pasan a en_central.

ALTER TABLE "med_cancelaciones" ADD COLUMN IF NOT EXISTS "enviada_at" timestamp with time zone;
ALTER TABLE "med_cancelaciones" ADD COLUMN IF NOT EXISTS "enviada_por_id" integer REFERENCES "users"("id") ON DELETE SET NULL;
ALTER TABLE "med_cancelaciones" ADD COLUMN IF NOT EXISTS "enviada_por" text DEFAULT '' NOT NULL;
ALTER TABLE "med_cancelaciones" ADD COLUMN IF NOT EXISTS "nota_envio" text DEFAULT '' NOT NULL;

UPDATE "med_cancelaciones"
   SET "estado" = 'en_central', "enviada_at" = COALESCE("resuelto_at", "updated_at"), "enviada_por" = "resuelto_por", "enviada_por_id" = "resuelto_por_id"
 WHERE "estado" = 'aceptada';
UPDATE "med_cancelaciones"
   SET "enviada_at" = COALESCE("resuelto_at", "updated_at"), "enviada_por" = "resuelto_por", "enviada_por_id" = "resuelto_por_id"
 WHERE "estado" = 'agenda_cancelada' AND "enviada_at" IS NULL;

-- Quien tenía la acción «central» de Cancelaciones pasa a tener el módulo nuevo «turnos» (Central de Turnos).
INSERT INTO "user_modules" ("user_id", "module_key", "level")
SELECT um."user_id", 'turnos', 'editar'
  FROM "user_modules" um
 WHERE um."module_key" = 'cancelaciones' AND um."acciones" IS NOT NULL AND 'central' = ANY(um."acciones")
   AND NOT EXISTS (SELECT 1 FROM "user_modules" x WHERE x."user_id" = um."user_id" AND x."module_key" = 'turnos');
UPDATE "user_modules" SET "acciones" = array_remove("acciones", 'central') WHERE "module_key" = 'cancelaciones' AND "acciones" IS NOT NULL;

UPDATE "perfiles"
   SET "permisos" = "permisos" || '{"turnos":"editar"}'::jsonb
 WHERE ("acciones" -> 'cancelaciones') ? 'central' AND NOT ("permisos" ? 'turnos');
UPDATE "perfiles"
   SET "acciones" = jsonb_set("acciones", '{cancelaciones}', COALESCE((SELECT jsonb_agg(a) FROM jsonb_array_elements("acciones" -> 'cancelaciones') a WHERE a <> '"central"'::jsonb), '[]'::jsonb))
 WHERE ("acciones" -> 'cancelaciones') ? 'central';
