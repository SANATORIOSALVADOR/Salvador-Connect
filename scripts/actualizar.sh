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

# Disco: cada construcción deja restos de Docker. Se borran los que no usa ningún contenedor (ni de este sistema
# ni de otros; nunca datos ni volúmenes) y, si igual queda poco lugar, no se construye: un disco lleno tira abajo
# las bases de datos de todos los sistemas del servidor.
limpiar_docker() { docker image prune -f >/dev/null 2>&1 || true; docker builder prune -f >/dev/null 2>&1 || true; }
limpiar_docker
LIBRE_GB="$(df -BG --output=avail "$DIR" | tail -1 | tr -dc '0-9')"
if [ "${LIBRE_GB:-0}" -lt 5 ]; then
  fallar "queda poco lugar en el disco (${LIBRE_GB:-0} GB libres, hacen falta 5). No se tocó nada. Ver: df -h / y sudo docker system df"
fi

paso "Reconstruyendo web y API (puede tardar unos minutos)"
INICIO="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
docker compose build api web || fallar "falló la construcción (el sistema anterior sigue funcionando)"

# Solo toca los contenedores de este sistema (db, api, web): nunca el nginx del servidor, puertos ni
# contenedores de otros sistemas que corran en la misma máquina.
docker compose up -d db api web || fallar "no se pudo reiniciar"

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

limpiar_docker   # restos de esta construcción (la imagen anterior de web y API)
echo "$DESPUES" > "$DIR/.version-instalada" 2>/dev/null || true
anotar "OK ${ANTES:-?} → $DESPUES"
echo
echo "${VERDE}${NEGRITA}✅ Actualizado a la versión $DESPUES${NORMAL} — en las computadoras, recargá con Ctrl+F5."
