-- Guardias Médicas → Control horario: fichajes del reloj importados desde Excel, comparados con las guardias cargadas.
-- Queda histórico por mes; las diferencias se pueden justificar.

-- Legajo del reloj en el profesional (se guarda la primera vez que se vincula; después se reconoce solo).
ALTER TABLE "profesionales" ADD COLUMN IF NOT EXISTS "legajo" text DEFAULT '' NOT NULL;
CREATE INDEX IF NOT EXISTS "profesionales_legajo_idx" ON "profesionales" ("legajo");

-- Cada archivo importado (para el historial y saber de dónde salió cada fichaje).
CREATE TABLE IF NOT EXISTS "guardia_fichaje_importaciones" (
	"id" serial PRIMARY KEY NOT NULL,
	"archivo" text DEFAULT '' NOT NULL,
	"area" text DEFAULT '' NOT NULL,
	"desde" date NOT NULL,
	"hasta" date NOT NULL,
	"personas" integer DEFAULT 0 NOT NULL,
	"fichajes" integer DEFAULT 0 NOT NULL,
	"importado_por_id" integer REFERENCES "users"("id") ON DELETE SET NULL,
	"importado_por" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

-- Un fichaje = una entrada (y su salida) de una persona. La salida puede ser de otro día: se guarda la duración.
CREATE TABLE IF NOT EXISTS "guardia_fichajes" (
	"id" serial PRIMARY KEY NOT NULL,
	"importacion_id" integer REFERENCES "guardia_fichaje_importaciones"("id") ON DELETE CASCADE,
	"legajo" text NOT NULL,
	"nombre" text DEFAULT '' NOT NULL,
	"profesional_id" integer REFERENCES "profesionales"("id") ON DELETE SET NULL,
	"fecha" date NOT NULL,
	"entrada" text,
	"salida" text,
	"minutos" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "guardia_fichajes_fecha_idx" ON "guardia_fichajes" ("fecha");
CREATE INDEX IF NOT EXISTS "guardia_fichajes_legajo_idx" ON "guardia_fichajes" ("legajo", "fecha");

-- Justificación de la diferencia de un día de una persona (ej. «cambio de guardia autorizado»).
CREATE TABLE IF NOT EXISTS "guardia_justificaciones" (
	"id" serial PRIMARY KEY NOT NULL,
	"profesional_id" integer NOT NULL REFERENCES "profesionales"("id") ON DELETE CASCADE,
	"fecha" date NOT NULL,
	"nota" text NOT NULL,
	"por" text DEFAULT '' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "guardia_justificaciones_dia_idx" ON "guardia_justificaciones" ("profesional_id", "fecha");
