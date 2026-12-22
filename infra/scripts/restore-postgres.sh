#!/usr/bin/env bash
# Validated PostgreSQL restore script with checksum verification and dry-run mode.
# Usage:
#   DATABASE_URL=postgresql://... ./infra/scripts/restore-postgres.sh <dump-file> [--dry-run] [--skip-checksum]
set -euo pipefail

DRY_RUN=false
SKIP_CHECKSUM=false
DUMP_FILE=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --dry-run)
      DRY_RUN=true
      shift
      ;;
    --skip-checksum)
      SKIP_CHECKSUM=true
      shift
      ;;
    -*)
      echo "Unknown option: $1" >&2
      exit 2
      ;;
    *)
      DUMP_FILE="$1"
      shift
      ;;
  esac
done

if [[ -z "$DUMP_FILE" ]]; then
  echo "Usage: restore-postgres.sh <dump-file> [--dry-run] [--skip-checksum]" >&2
  exit 2
fi

if [[ "$DRY_RUN" == "true" ]]; then
  echo "[dry-run] Would verify dump file exists: ${DUMP_FILE}"
  if [[ "$SKIP_CHECKSUM" == "false" ]]; then
    echo "[dry-run] Would verify SHA-256 checksum: ${DUMP_FILE}.sha256"
  fi
  echo "[dry-run] Would validate archive table of contents: pg_restore --list ${DUMP_FILE}"
  echo "[dry-run] Would restore with: pg_restore --clean --if-exists --no-owner --no-privileges --dbname=\$DATABASE_URL ${DUMP_FILE}"
  exit 0
fi

if [[ ! -f "$DUMP_FILE" ]]; then
  echo "Dump file not found: ${DUMP_FILE}" >&2
  exit 1
fi

if [[ -z "${DATABASE_URL:-}" ]]; then
  echo "DATABASE_URL is required (do not pass credentials as CLI args)." >&2
  exit 1
fi

if [[ "$SKIP_CHECKSUM" == "false" ]]; then
  CHECKSUM_FILE="${DUMP_FILE}.sha256"
  if [[ ! -f "$CHECKSUM_FILE" ]]; then
    echo "Checksum file missing: ${CHECKSUM_FILE} (pass --skip-checksum to override)" >&2
    exit 1
  fi
  command -v sha256sum >/dev/null 2>&1 || { echo "sha256sum not found in PATH" >&2; exit 1; }
  sha256sum --check "${CHECKSUM_FILE}"
fi

command -v pg_restore >/dev/null 2>&1 || { echo "pg_restore not found in PATH" >&2; exit 1; }

# Validate archive before touching target DB.
pg_restore --list "${DUMP_FILE}" >/dev/null
pg_restore --clean --if-exists --no-owner --no-privileges --dbname="${DATABASE_URL}" "${DUMP_FILE}"

echo "Restore completed from: ${DUMP_FILE}"
