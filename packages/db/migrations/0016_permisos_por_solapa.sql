-- Permisos por solapa: cada solapa de Administración, Inventario, Cancelaciones Médicos y Central de Turnos pasa a tener
-- su propia acción de «ver», y algunas acciones se separan (Cancelaciones: «enviar»; Central: «devolver»).
-- Quien tenía acciones a medida conserva exactamente lo que veía y hacía.

CREATE OR REPLACE FUNCTION pg_temp.sumar(acc text[], extra text[]) RETURNS text[] LANGUAGE sql AS $$
  SELECT ARRAY(SELECT DISTINCT unnest(acc || extra))
$$;

UPDATE "user_modules" SET "acciones" = pg_temp.sumar("acciones", ARRAY['ver_agenda','ver_fiscal','ver_cheques','ver_documentos','ver_tareas','ver_recurrentes','ver_contactos'])
 WHERE "module_key" = 'administracion' AND "acciones" IS NOT NULL;
UPDATE "user_modules" SET "acciones" = pg_temp.sumar("acciones", ARRAY['ver_controles','ver_fallas','ver_historial'])
 WHERE "module_key" = 'inventario' AND "acciones" IS NOT NULL;
UPDATE "user_modules" SET "acciones" = pg_temp.sumar("acciones", ARRAY['ver_historial'] || CASE WHEN 'resolver' = ANY("acciones") THEN ARRAY['enviar'] ELSE ARRAY[]::text[] END)
 WHERE "module_key" = 'cancelaciones' AND "acciones" IS NOT NULL;
UPDATE "user_modules" SET "acciones" = pg_temp.sumar("acciones", ARRAY['ver_historial'] || CASE WHEN 'cancelar' = ANY("acciones") THEN ARRAY['devolver'] ELSE ARRAY[]::text[] END)
 WHERE "module_key" = 'turnos' AND "acciones" IS NOT NULL;

-- Perfiles: { modulo: [acciones] } en jsonb.
CREATE OR REPLACE FUNCTION pg_temp.sumar_j(acc jsonb, extra text[]) RETURNS jsonb LANGUAGE sql AS $$
  SELECT to_jsonb(ARRAY(SELECT DISTINCT x FROM (SELECT jsonb_array_elements_text(acc) AS x UNION SELECT unnest(extra)) t))
$$;

UPDATE "perfiles" SET "acciones" = jsonb_set("acciones", '{administracion}', pg_temp.sumar_j("acciones" -> 'administracion', ARRAY['ver_agenda','ver_fiscal','ver_cheques','ver_documentos','ver_tareas','ver_recurrentes','ver_contactos']))
 WHERE jsonb_typeof("acciones" -> 'administracion') = 'array';
UPDATE "perfiles" SET "acciones" = jsonb_set("acciones", '{inventario}', pg_temp.sumar_j("acciones" -> 'inventario', ARRAY['ver_controles','ver_fallas','ver_historial']))
 WHERE jsonb_typeof("acciones" -> 'inventario') = 'array';
UPDATE "perfiles" SET "acciones" = jsonb_set("acciones", '{cancelaciones}', pg_temp.sumar_j("acciones" -> 'cancelaciones', ARRAY['ver_historial'] || CASE WHEN ("acciones" -> 'cancelaciones') ? 'resolver' THEN ARRAY['enviar'] ELSE ARRAY[]::text[] END))
 WHERE jsonb_typeof("acciones" -> 'cancelaciones') = 'array';
UPDATE "perfiles" SET "acciones" = jsonb_set("acciones", '{turnos}', pg_temp.sumar_j("acciones" -> 'turnos', ARRAY['ver_historial'] || CASE WHEN ("acciones" -> 'turnos') ? 'cancelar' THEN ARRAY['devolver'] ELSE ARRAY[]::text[] END))
 WHERE jsonb_typeof("acciones" -> 'turnos') = 'array';
