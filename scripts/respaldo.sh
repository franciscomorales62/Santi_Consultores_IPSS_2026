#!/usr/bin/env bash
# RNF_06: respaldo diario de la base de datos y de los documentos privados.
# Uso (en el servidor, desde la carpeta del proyecto):  ./scripts/respaldo.sh
# Programarlo a diario con cron:  15 3 * * * cd /opt/santiapp && ./scripts/respaldo.sh >> respaldos/respaldo.log 2>&1
set -euo pipefail
COMPOSE="docker compose -f compose.produccion.yml"
DESTINO="${DESTINO:-./respaldos}"
FECHA=$(date +%F_%H%M)
mkdir -p "$DESTINO"
set -a; . ./.env; set +a
$COMPOSE exec -T db pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc > "$DESTINO/bd_$FECHA.dump"
$COMPOSE exec -T backend tar czf - -C /app media_privada > "$DESTINO/documentos_$FECHA.tgz"
# Conserva 14 días.
find "$DESTINO" -name 'bd_*.dump' -mtime +14 -print -exec rm {} \;
find "$DESTINO" -name 'documentos_*.tgz' -mtime +14 -print -exec rm {} \;
echo "$(date -Is) respaldo OK: bd_$FECHA.dump documentos_$FECHA.tgz"
