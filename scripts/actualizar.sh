#!/usr/bin/env bash
# Actualiza todo el sistema de un tirón, con un solo comando:
#
#   sudo bash ~/salvador-connect/scripts/actualizar.sh
#
# Baja los cambios de GitHub, reconstruye web y API, reinicia, espera a que responda y muestra un resumen.
# Si algo falla, el sistema anterior sigue funcionando. Cada actualización queda anotada en actualizaciones.log.
set -euo pipefail

DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$DIR"

VERDE=$'\e[32m'; ROJO=$'\e[31m'; AMARILLO=$'\e[33m'; NEGRITA=$'\e[1m'; NORMAL=$'\e[0m'
paso() { echo; echo "${NEGRITA}▶ $*${NORMAL}"; }
ok() { echo "  ${VERDE}✔${NORMAL} $*"; }
aviso() { echo "  ${AMARILLO}!${NORMAL} $*"; }
anotar() { echo "$(date '+%Y-%m-%d %H:%M:%S') | $*" >> "$DIR/actualizaciones.log" 2>/dev/null || true; }
fallar() {
  echo
  echo "${ROJO}${NEGRITA}✘ La actualización no terminó: $*${NORMAL}"
  echo "  Mandale a Sistemas estas últimas líneas:"
  docker compose logs --tail 25 api web 2>/dev/null || true
  anotar "ERROR ${ANTES:-?} → ${DESPUES:-?}: $*"
  exit 1
}

# Git con el dueño de la carpeta (con sudo, git se niega a trabajar en una carpeta de otro usuario).
DUENO="$(stat -c %U "$DIR")"
git_() { if [ "$(id -u)" -eq 0 ] && [ "$DUENO" != "root" ]; then sudo -u "$DUENO" git -C "$DIR" "$@"; else git -C "$DIR" "$@"; fi; }

if [ -z "${ACTUALIZAR_SEGUNDA_VUELTA:-}" ]; then
  # Una sola actualización a la vez.
  exec 9> /tmp/sanatorio-actualizar.lock
  flock -n 9 || { echo "${ROJO}Ya hay una actualización en curso. Esperá a que termine.${NORMAL}"; exit 1; }

  echo "${NEGRITA}=== Sanatorio del Salvador · actualizar el sistema ===${NORMAL}"
  paso "Bajando los cambios de GitHub"
  ANTES="$(git_ rev-parse --short HEAD)"
  git_ fetch --quiet origin || fallar "no se pudo conectar con GitHub (¿hay internet en el servidor?)"
  RAMA="$(git_ rev-parse --abbrev-ref HEAD)"; [ "$RAMA" = "HEAD" ] && RAMA="main"
  if [ "$ANTES" != "$(git_ rev-parse --short "origin/$RAMA")" ]; then
    git_ log --format='    • %s' "HEAD..origin/$RAMA" | head -20
    git_ reset --quiet --hard "origin/$RAMA" || fallar "no se pudieron aplicar los cambios"
    # Seguir con la versión recién bajada de este mismo script.
    export ACTUALIZAR_SEGUNDA_VUELTA=1 ANTES
    exec bash "$DIR/scripts/actualizar.sh"
  fi
fi

# Lo que importa es la versión que está corriendo (no la del código): si alguien hizo «git pull» a mano, el código
# puede estar al día y el sistema no. Se anota en .version-instalada al terminar bien.
INSTALADA="$(cat "$DIR/.version-instalada" 2>/dev/null || true)"
DESPUES="$(git_ rev-parse --short HEAD)"
if [ "$INSTALADA" = "$DESPUES" ]; then
  ok "Ya está actualizado: la versión $DESPUES está instalada y no hay cambios nuevos."
  exit 0
fi
ok "Código en la versión $DESPUES${INSTALADA:+ (instalada: $INSTALADA)}"
ANTES="${ANTES:-${INSTALADA:-?}}"

paso "Reconstruyendo web y API (puede tardar unos minutos)"
INICIO="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
docker compose build --no-cache api web || fallar "falló la construcción (el sistema anterior sigue funcionando)"

# Se quitó el acceso por nombre (sanatorio.salvador.connect, dic-2026): se entra solo por IP.
# Limpia lo que había instalado en el servidor (si ya no está, no hace nada).
if [ -f .env ] && grep -qE '^(COMPOSE_PROFILES=dns|SITE_URL=|SITE_NAME=|DNS_UPSTREAM_)' .env; then
  cp -p .env ".env.bak.$(date +%Y%m%d%H%M%S)"
  grep -vE '^(COMPOSE_PROFILES=dns|SITE_URL=|SITE_NAME=|DNS_UPSTREAM_)' .env > .env.nuevo || true
  cat .env.nuevo > .env && rm -f .env.nuevo   # cat conserva dueño y permisos del .env
  ok "Quitado el acceso por nombre del .env (copia en .env.bak.*)"
fi
SITIOS=""
for f in /etc/nginx/sites-enabled/salvador-connect.conf /etc/nginx/sites-available/salvador-connect.conf /etc/nginx/conf.d/salvador-connect.conf; do
  if [ -e "$f" ] || [ -L "$f" ]; then rm -f "$f" && SITIOS=1; fi
done
if [ -n "$SITIOS" ]; then
  rm -rf /var/www/salvador-connect-estado
  if nginx -t >/dev/null 2>&1; then systemctl reload nginx 2>/dev/null || nginx -s reload 2>/dev/null || true; fi
  ok "Quitado el sitio sanatorio.salvador.connect del nginx del servidor"
fi

# --remove-orphans: saca contenedores de servicios que ya no existen (ej. el DNS interno del acceso por nombre).
docker compose up -d --remove-orphans || fallar "no se pudo reiniciar"

paso "Esperando a que el sistema responda"
leer_env() { grep -E "^$1=" .env 2>/dev/null | tail -1 | cut -d= -f2- | tr -d "\"'" || true; }
API_BIND="$(leer_env API_BIND)"; API_BIND="${API_BIND:-127.0.0.1:5000}"
WEB_BIND="$(leer_env WEB_BIND)"; WEB_BIND="${WEB_BIND:-0.0.0.0:8080}"
for _ in $(seq 1 60); do curl -fs -m 3 "http://127.0.0.1:${API_BIND##*:}/api/health" >/dev/null 2>&1 && break; sleep 2; done
curl -fs -m 3 "http://127.0.0.1:${API_BIND##*:}/api/health" >/dev/null 2>&1 || fallar "la API no responde después de 2 minutos"
ok "API funcionando"
if curl -fs -m 5 -o /dev/null "http://127.0.0.1:${WEB_BIND##*:}/"; then ok "Web funcionando"; else aviso "La web no respondió (revisá con: docker compose ps)"; fi
MIG="$(docker compose logs --since "$INICIO" api 2>/dev/null | grep -o '"migracion":"[^"]*"' | cut -d'"' -f4 || true)"
if [ -n "$MIG" ]; then ok "Base de datos actualizada:"; echo "$MIG" | sed 's/^/      • /'; fi

echo "$DESPUES" > "$DIR/.version-instalada" 2>/dev/null || true
anotar "OK ${ANTES:-?} → $DESPUES"
echo
echo "${VERDE}${NEGRITA}✅ Actualizado a la versión $DESPUES${NORMAL} — en las computadoras, recargá con Ctrl+F5."
