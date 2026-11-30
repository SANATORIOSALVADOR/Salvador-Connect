#!/usr/bin/env bash
# Actualiza el sistema en el servidor con un solo comando:
#
#   sudo bash ~/salvador-connect/scripts/actualizar.sh
#
# Hace: baja los cambios de GitHub → detecta qué cambió → reconstruye solo lo necesario (web, API o ambos) →
# reinicia → espera a que responda → muestra las migraciones aplicadas y un resumen. Si algo falla, el sistema
# anterior sigue funcionando (los contenedores se reemplazan recién cuando la construcción terminó bien).
#
# Opciones:
#   --todo            reconstruye web y API aunque no hayan cambiado
#   --rapido          usa la caché de Docker (más rápido; por defecto se construye sin caché)
#   --instalar-atajo  deja el comando «actualizar» disponible en el servidor (se hace una sola vez)
#
# Cada actualización queda anotada en actualizaciones.log (en la carpeta del sistema).
set -euo pipefail

DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$DIR"

TODO=0
CACHE="--no-cache"
for a in "$@"; do
  case "$a" in
    --todo) TODO=1 ;;
    --rapido) CACHE="" ;;
    --instalar-atajo)
      if [ "$(id -u)" -ne 0 ]; then echo "Para instalar el atajo: sudo bash $0 --instalar-atajo"; exit 1; fi
      printf '#!/usr/bin/env bash\nexec bash "%s/scripts/actualizar.sh" "$@"\n' "$DIR" > /usr/local/bin/actualizar
      chmod 755 /usr/local/bin/actualizar
      echo "Listo: desde ahora alcanza con escribir  sudo actualizar"
      exit 0
      ;;
    -h|--help) sed -n '2,15p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Opción desconocida: $a (usá --help)"; exit 1 ;;
  esac
done

VERDE=$'\e[32m'; ROJO=$'\e[31m'; AMARILLO=$'\e[33m'; NEGRITA=$'\e[1m'; NORMAL=$'\e[0m'
paso() { echo; echo "${NEGRITA}▶ $*${NORMAL}"; }
ok() { echo "  ${VERDE}✔${NORMAL} $*"; }
aviso() { echo "  ${AMARILLO}!${NORMAL} $*"; }
LOG="$DIR/actualizaciones.log"
anotar() { echo "$(date '+%Y-%m-%d %H:%M:%S') | $*" >> "$LOG" 2>/dev/null || true; }

fallar() {
  echo
  echo "${ROJO}${NEGRITA}✘ La actualización no terminó: $*${NORMAL}"
  echo "  El sistema que estaba funcionando sigue en marcha (si llegó a reiniciarse, mirá las líneas de abajo)."
  if [ -n "${SERVICIOS:-}" ]; then
    echo; echo "Últimas líneas de ${SERVICIOS}:"; docker compose logs --tail 25 $SERVICIOS 2>/dev/null || true
  fi
  anotar "ERROR $ANTES → ${DESPUES:-?}: $*"
  exit 1
}

# Una sola actualización a la vez.
exec 9> /tmp/sanatorio-actualizar.lock
flock -n 9 || { echo "${ROJO}Ya hay una actualización en curso. Esperá a que termine.${NORMAL}"; exit 1; }

# Git con el dueño de la carpeta (con sudo, git se niega a trabajar en una carpeta de otro usuario).
DUENO="$(stat -c %U "$DIR")"
git_() {
  if [ "$(id -u)" -eq 0 ] && [ "$DUENO" != "root" ]; then sudo -u "$DUENO" git -C "$DIR" "$@"; else git -C "$DIR" "$@"; fi
}

command -v docker >/dev/null || { echo "No encuentro docker."; exit 1; }
docker compose version >/dev/null 2>&1 || { echo "No encuentro «docker compose»."; exit 1; }
[ -f .env ] || aviso "No hay .env en $DIR (se usan los valores por defecto)."

echo "${NEGRITA}=== Sanatorio del Salvador · actualizar el sistema ===${NORMAL}"
echo "Carpeta: $DIR"

# ---------- 1. Qué hay nuevo ----------
paso "Buscando cambios en GitHub"
ANTES="$(git_ rev-parse --short HEAD)"
git_ fetch --quiet origin || fallar "no se pudo conectar con GitHub (¿hay internet en el servidor?)"
RAMA="$(git_ rev-parse --abbrev-ref HEAD)"
[ "$RAMA" = "HEAD" ] && RAMA="main"
REMOTO="origin/$RAMA"
NUEVO="$(git_ rev-parse --short "$REMOTO")"
echo "  Versión instalada: ${NEGRITA}$ANTES${NORMAL} — $(git_ log -1 --format='%s (%cd)' --date=format:'%d/%m %H:%M' HEAD)"

if [ "$ANTES" = "$NUEVO" ] && [ "$TODO" -eq 0 ]; then
  ok "Ya está actualizado: no hay cambios nuevos."
  echo "  (Para reconstruir igual: sudo bash $0 --todo)"
  exit 0
fi

if [ "$ANTES" != "$NUEVO" ]; then
  echo "  Cambios nuevos:"
  git_ log --format='    • %s' "HEAD..$REMOTO" | head -20
  CAMBIADOS="$(git_ diff --name-only HEAD "$REMOTO")"
else
  CAMBIADOS=""
fi

if [ -n "$(git_ status --porcelain --untracked-files=no)" ]; then
  aviso "Hay archivos modificados a mano en el servidor: se descartan para quedar igual que GitHub."
  git_ status --short --untracked-files=no | sed 's/^/      /'
fi

# ---------- 2. Bajar los cambios ----------
paso "Bajando los cambios"
git_ reset --quiet --hard "$REMOTO" || fallar "no se pudieron aplicar los cambios de GitHub"
DESPUES="$(git_ rev-parse --short HEAD)"
ok "Código en la versión $DESPUES"

# ---------- 3. Qué hay que reconstruir ----------
API=0; WEB=0; COMPOSE=0
if [ "$TODO" -eq 1 ]; then
  API=1; WEB=1
else
  while IFS= read -r f; do
    [ -z "$f" ] && continue
    case "$f" in
      apps/api/*|packages/db/*|packages/api-zod/*) API=1 ;;
      apps/web/*|packages/api-client-react/*) WEB=1 ;;
      packages/*|package.json|pnpm-lock.yaml|pnpm-workspace.yaml|tsconfig*.json|Dockerfile|.dockerignore) API=1; WEB=1 ;;
      docker-compose.yml|nginx/*|docker/*) COMPOSE=1 ;;
    esac
  done <<< "$CAMBIADOS"
fi
SERVICIOS=""
[ "$API" -eq 1 ] && SERVICIOS="api"
[ "$WEB" -eq 1 ] && SERVICIOS="${SERVICIOS:+$SERVICIOS }web"

if [ -z "$SERVICIOS" ] && [ "$COMPOSE" -eq 0 ]; then
  ok "Los cambios no tocan el sistema en uso (documentación, ayudas): no hace falta reconstruir."
  anotar "OK $ANTES → $DESPUES (sin reconstruir)"
  echo; echo "${VERDE}${NEGRITA}✅ Actualizado a la versión $DESPUES${NORMAL}"
  exit 0
fi

# ---------- 4. Construir y reiniciar ----------
INICIO="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
if [ -n "$SERVICIOS" ]; then
  paso "Construyendo: $SERVICIOS ${CACHE:+(sin caché, puede tardar unos minutos)}"
  # shellcheck disable=SC2086
  docker compose build $CACHE $SERVICIOS || fallar "falló la construcción (el sistema anterior sigue funcionando)"
  ok "Construido"
  paso "Reiniciando: $SERVICIOS"
  # shellcheck disable=SC2086
  docker compose up -d --force-recreate $SERVICIOS || fallar "no se pudo reiniciar"
fi
if [ "$COMPOSE" -eq 1 ]; then
  paso "Aplicando cambios de configuración de los contenedores"
  docker compose up -d || fallar "no se pudo aplicar la configuración nueva"
fi

# ---------- 5. Esperar a que responda ----------
leer_env() { grep -E "^$1=" .env 2>/dev/null | tail -1 | cut -d= -f2- | tr -d "\"'" || true; }
API_BIND="$(leer_env API_BIND)"; API_BIND="${API_BIND:-127.0.0.1:5000}"
WEB_BIND="$(leer_env WEB_BIND)"; WEB_BIND="${WEB_BIND:-0.0.0.0:8080}"
API_URL="http://127.0.0.1:${API_BIND##*:}/api/health"
WEB_URL="http://127.0.0.1:${WEB_BIND##*:}/"

paso "Esperando a que el sistema responda"
listo=0
for _ in $(seq 1 60); do
  if curl -fs -m 3 "$API_URL" >/dev/null 2>&1; then listo=1; break; fi
  sleep 2
done
[ "$listo" -eq 1 ] || fallar "la API no responde después de 2 minutos"
ok "API funcionando"
if curl -fs -m 5 -o /dev/null "$WEB_URL"; then ok "Web funcionando"; else aviso "La web no respondió en $WEB_URL (revisá con: docker compose ps)"; fi

if [ "$API" -eq 1 ]; then
  MIG="$(docker compose logs --since "$INICIO" api 2>/dev/null | grep -o '"migracion":"[^"]*"' | cut -d'"' -f4 || true)"
  if [ -n "$MIG" ]; then
    ok "Base de datos actualizada:"; echo "$MIG" | sed 's/^/      • /'
  else
    ok "Base de datos: sin cambios"
  fi
fi

# ---------- 6. Resumen ----------
QUE="$SERVICIOS"; [ "$COMPOSE" -eq 1 ] && QUE="${QUE:+$QUE + }configuración"
anotar "OK $ANTES → $DESPUES ($QUE)"
echo
echo "${VERDE}${NEGRITA}✅ Actualizado a la versión $DESPUES${NORMAL} ($(git_ log -1 --format='%s' HEAD))"
echo "   En las computadoras, recargá la página con Ctrl+F5."
