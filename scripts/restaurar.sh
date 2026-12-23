#!/usr/bin/env bash
# RNF_06: restauración de un respaldo. REEMPLAZA los datos actuales por los del respaldo.
# Uso:  ./scripts/restaurar.sh respaldos/bd_2026-12-21_031500.dump respaldos/documentos_2026-12-21_031500.tgz
# Pide confirmación; para usarlo sin preguntas:  CONFIRMAR=si ./scripts/restaurar.sh ...
set -euo pipefail
COMPOSE="${COMPOSE:-docker compose -f compose.produccion.yml}"
if [ $# -ne 2 ] || [ ! -s "$1" ] || [ ! -s "$2" ]; then
  echo "Uso: $0 <bd_….dump> <documentos_….tgz>" >&2
  exit 1
fi
if [ "${CONFIRMAR:-}" != "si" ]; then
  read -r -p "Se reemplazarán los datos actuales por los del respaldo. Escribe RESTAURAR para seguir: " respuesta
  [ "$respuesta" = "RESTAURAR" ] || { echo "Cancelado: no se cambió nada."; exit 1; }
fi
# Se comprueban los dos archivos antes de tocar nada.
$COMPOSE exec -T db pg_restore --list < "$1" > /dev/null
tar tzf "$2" > /dev/null
inicio=$(date +%s)
$COMPOSE stop backend
# Pase lo que pase, la aplicación vuelve a quedar encendida.
trap '$COMPOSE start backend' EXIT
# Primero se lee el respaldo completo; si está dañado, no se toca la base.
# Luego se reemplaza todo en una sola transacción: si algo falla, la base queda como estaba.
$COMPOSE exec -T db sh -c '
  set -e
  carpeta=$(mktemp -d); trap "rm -rf $carpeta" EXIT
  cat > "$carpeta/copia.dump"
  pg_restore --no-owner -f "$carpeta/copia.sql" "$carpeta/copia.dump"
  echo "SET client_min_messages = warning; DROP SCHEMA public CASCADE; CREATE SCHEMA public AUTHORIZATION pg_database_owner;" > "$carpeta/inicio.sql"
  psql -q -v ON_ERROR_STOP=1 --single-transaction -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f "$carpeta/inicio.sql" -f "$carpeta/copia.sql" > /dev/null' < "$1"
$COMPOSE run --rm --no-deps -T backend tar xzf - -C /app < "$2"
echo "Restauración terminada en $(( $(date +%s) - inicio )) s"
