#!/usr/bin/env bash
# RNF_06: restauración de un respaldo (probar al menos una vez y anotar el tiempo en docs/pruebas).
# Uso:  ./scripts/restaurar.sh respaldos/bd_2026-12-21_0315.dump respaldos/documentos_2026-12-21_0315.tgz
set -euo pipefail
COMPOSE="docker compose -f compose.produccion.yml"
set -a; . ./.env; set +a
inicio=$(date +%s)
$COMPOSE exec -T db pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists < "$1"
$COMPOSE exec -T backend tar xzf - -C /app < "$2"
echo "Restauración terminada en $(( $(date +%s) - inicio )) s"
