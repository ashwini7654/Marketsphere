#!/usr/bin/env bash
# Timestamped PostgreSQL backup script with checksum and rotation.
# Usage:
#   DATABASE_URL=postgresql://... ./infra/scripts/backup-postgres.sh [--dry-run] [--out-dir DIR] [--retain DAYS]
set -euo pipefail

DRY_RUN=false
OUT_DIR="${BACKUP_DIR:-./backups/postgres}"
RETAIN_DAYS="${BACKUP_RETENTION_DAYS:-14}"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --dry-run)
      DRY_RUN=true
      shift
      ;;
    --out-dir)
      OUT_DIR="$2"
      shift 2
      ;;
    --retain)
      RETAIN_DAYS="$2"
      shift 2
      ;;
    *)
      echo "Unknown option: $1" >&2
      exit 2
      ;;
  esac
done

if ! [[ "$RETAIN_DAYS" =~ ^[0-9]+$ ]] || [[ "$RETAIN_DAYS" -lt 1 ]]; then
  echo "Invalid retention days: $RETAIN_DAYS (must be integer >= 1)" >&2
  exit 2
fi

TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
DB_NAME="${POSTGRES_DB:-marketsphere}"
DUMP_FILE="${OUT_DIR}/${DB_NAME}_${TIMESTAMP}.dump"
CHECKSUM_FILE="${DUMP_FILE}.sha256"

if [[ "$DRY_RUN" == "true" ]]; then
  echo "[dry-run] Would ensure directory: ${OUT_DIR}"
  echo "[dry-run] Would run: pg_dump --format=custom --no-owner --no-privileges --file=${DUMP_FILE} \$DATABASE_URL"
  echo "[dry-run] Would write SHA-256 checksum: ${CHECKSUM_FILE}"
  echo "[dry-run] Would delete ${DB_NAME}_*.dump* older than ${RETAIN_DAYS} day(s) in ${OUT_DIR}"
  exit 0
fi

if [[ -z "${DATABASE_URL:-}" ]]; then
  echo "DATABASE_URL is required (do not pass credentials as CLI args)." >&2
  exit 1
fi

command -v pg_dump >/dev/null 2>&1 || { echo "pg_dump not found in PATH" >&2; exit 1; }
command -v sha256sum >/dev/null 2>&1 || { echo "sha256sum not found in PATH" >&2; exit 1; }

mkdir -p "${OUT_DIR}"
pg_dump --format=custom --no-owner --no-privileges --file="${DUMP_FILE}" "${DATABASE_URL}"
sha256sum "${DUMP_FILE}" > "${CHECKSUM_FILE}"

# Rotate expired dumps and checksums.
find "${OUT_DIR}" -maxdepth 1 -type f -name "${DB_NAME}_*.dump*" -mtime +"${RETAIN_DAYS}" -delete

echo "Backup completed: ${DUMP_FILE}"
echo "Checksum written: ${CHECKSUM_FILE}"
