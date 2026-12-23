#!/usr/bin/env bash
# RNF_06: respaldo diario de la base de datos y de los documentos privados.
# Uso (en el servidor, desde la carpeta del proyecto):  ./scripts/respaldo.sh
# Programarlo a diario con cron (crear antes la carpeta respaldos):  15 3 * * * cd /opt/santiapp && ./scripts/respaldo.sh >> respaldos/respaldo.log 2>&1
# Contiene datos personales: guardar además una copia fuera del servidor.
set -euo pipefail
umask 077
COMPOSE="${COMPOSE:-docker compose -f compose.produccion.yml}"
DESTINO="${DESTINO:-./respaldos}"
FECHA=$(date +%F_%H%M%S)
BD="$DESTINO/bd_$FECHA.dump"
DOCUMENTOS="$DESTINO/documentos_$FECHA.tgz"
inicio=$(date +%s)
mkdir -p "$DESTINO"
# Se escribe con otro nombre hasta comprobarlo: un respaldo cortado nunca queda como válido.
trap 'rm -f "$BD.parcial" "$DOCUMENTOS.parcial"' EXIT
# Primero la base y luego los documentos: así ningún registro del respaldo queda sin su archivo.
$COMPOSE exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$BD.parcial"
$COMPOSE exec -T backend tar czf - -C /app media_privada > "$DOCUMENTOS.parcial"
$COMPOSE exec -T db pg_restore --list < "$BD.parcial" > /dev/null
tar tzf "$DOCUMENTOS.parcial" > /dev/null
mv "$BD.parcial" "$BD"
mv "$DOCUMENTOS.parcial" "$DOCUMENTOS"
# Conserva 14 días. Solo se llega aquí si el respaldo nuevo quedó bien.
find "$DESTINO" -maxdepth 1 -name 'bd_*.dump' -mtime +14 -print -exec rm {} \;
find "$DESTINO" -maxdepth 1 -name 'documentos_*.tgz' -mtime +14 -print -exec rm {} \;
echo "$(date -Is) respaldo OK en $(( $(date +%s) - inicio )) s: $BD ($(du -h "$BD" | cut -f1)) $DOCUMENTOS ($(du -h "$DOCUMENTOS" | cut -f1))"
