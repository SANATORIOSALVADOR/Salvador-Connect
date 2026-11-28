-- Guardias Médicas: «ver» queda solo para el calendario (y quién está de guardia ahora). La solapa Registro pasa a ser
-- su propia acción («registro»), así se puede dar acceso solo al calendario (ej. una computadora fija en el sector).
-- Quien ya tenía acciones a medida con «ver» conserva el Registro.
UPDATE "user_modules"
   SET "acciones" = array_append("acciones", 'registro')
 WHERE "module_key" = 'guardias' AND "acciones" IS NOT NULL AND 'ver' = ANY("acciones") AND NOT ('registro' = ANY("acciones"));

UPDATE "perfiles"
   SET "acciones" = jsonb_set("acciones", '{guardias}', ("acciones" -> 'guardias') || '["registro"]'::jsonb)
 WHERE jsonb_typeof("acciones" -> 'guardias') = 'array' AND ("acciones" -> 'guardias') ? 'ver' AND NOT (("acciones" -> 'guardias') ? 'registro');
