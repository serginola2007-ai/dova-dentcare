#!/usr/bin/env bash
# Copia de seguridad de DOVA: vuelca, cifra, y PRUEBA la copia restaurándola en una base aislada y vacía.
# La corre .github/workflows/copias.yml todos los días; también sirve a mano.
#   BASE            base a copiar (solo se lee)
#   CLAVE           clave de cifrado, 20 caracteres o más
#   PRUEBA_BASE     base VACÍA y LOCAL para probar la restauración (nunca la real: se rechaza si no es localhost)
#   PG_DOCKER       imagen con las herramientas de PostgreSQL (vacío = las instaladas)
#   DOVA_URL, CRON  opcionales: informan el resultado a DOVA (Plataforma → Estado del sistema)
# Deja <nombre>.dump.gpg y su .sha256 en la carpeta actual.
set -euo pipefail
umask 077
etapa="preparar"; ok=false; rest=null; bytes=0; tablas=0; pac=0; tur=0; huella=""; nombre=""
tmp=$(mktemp -d)
pg() { if [ -n "${PG_DOCKER:-}" ]; then docker run --rm -i --network host -e URL "$PG_DOCKER" "$@"; else "$@"; fi; }
sql() { URL="$1" pg sh -c 'psql "$URL" -AtX -v ON_ERROR_STOP=1' <<< "$2"; }
informar() {
  local c=$? det="copia y prueba correctas"
  # Lo único sin cifrar: el volcado temporal.
  rm -f "$tmp/volcado.dump" "$tmp/restaurar.dump" "$tmp/lista"; rmdir "$tmp" 2>/dev/null || true
  [ "$c" = 0 ] || det="falló al $etapa"
  if [ -n "${DOVA_URL:-}" ] && [ -n "${CRON:-}" ]; then
    curl -sS -o /dev/null --max-time 90 --retry 3 --retry-all-errors -X POST -H "X-DOVA-CRON: $CRON" -H 'content-type: application/json' \
      -d "{\"ok\":$ok,\"restauracion\":$rest,\"bytes\":$bytes,\"tablas\":$tablas,\"pacientes\":$pac,\"turnos\":$tur,\"huella\":\"$huella\",\"detalle\":\"$det\"}" \
      "$DOVA_URL/api/recordatorios/cron/copia" || echo "::warning::No se pudo informar el resultado a DOVA"
  fi
  [ "$c" = 0 ] || echo "::error::La copia de seguridad falló al $etapa. Guía: docs/COPIAS.md"
  exit "$c"
}
trap informar EXIT

if [ -z "${BASE:-}" ] || [ -z "${CLAVE:-}" ]; then etapa="leer los secretos (faltan DOVA_BACKUP_DATABASE_URL o DOVA_BACKUP_CLAVE)"; exit 1; fi
if [ ${#CLAVE} -lt 20 ]; then etapa="leer la clave (tiene menos de 20 caracteres)"; exit 1; fi

etapa="conectar con la base"
antes=$(sql "$BASE" "SELECT (SELECT count(*) FROM pacientes)||' '||(SELECT count(*) FROM turnos)")
etapa="volcar la base"
nombre="dova-$(date -u +%Y%m%d-%H%M).dump"
URL="$BASE" pg sh -c 'pg_dump "$URL" -Fc --no-owner --no-acl' > "$tmp/volcado.dump"
etapa="revisar el volcado"
pg pg_restore --list < "$tmp/volcado.dump" > "$tmp/lista"
for t in pacientes turnos usuarios auditoria; do
  grep -q "TABLE DATA public $t " "$tmp/lista" || { etapa="revisar el volcado (no trae la tabla $t)"; exit 1; }
done
etapa="cifrar la copia"
printf '%s' "$CLAVE" | gpg --batch --yes --pinentry-mode loopback --passphrase-fd 0 --symmetric --cipher-algo AES256 -o "$nombre.gpg" "$tmp/volcado.dump"
rm -f "$tmp/volcado.dump"
sha256sum "$nombre.gpg" > "$nombre.gpg.sha256"
huella=$(cut -d' ' -f1 "$nombre.gpg.sha256"); bytes=$(stat -c %s "$nombre.gpg"); ok=true
if [ -n "${GITHUB_OUTPUT:-}" ]; then { echo "nombre=$nombre"; echo "hay=si"; } >> "$GITHUB_OUTPUT"; fi

if [ -n "${PRUEBA_BASE:-}" ]; then
  rest=false; etapa="probar la restauración"
  # Nunca sobre una base real: solo local y sin tablas.
  if ! grep -Eq '@(localhost|127\.0\.0\.1)[:/]' <<< "$PRUEBA_BASE"; then etapa="probar la restauración (PRUEBA_BASE no es local: no se toca)"; exit 1; fi
  vacia=$(sql "$PRUEBA_BASE" "SELECT count(*) FROM information_schema.tables WHERE table_schema='public'")
  if [ "$vacia" != 0 ]; then etapa="probar la restauración (PRUEBA_BASE no está vacía: no se toca)"; exit 1; fi
  # Se parte del archivo CIFRADO, el mismo que se guarda: prueba la clave, la huella y el contenido.
  sha256sum -c --quiet "$nombre.gpg.sha256"
  printf '%s' "$CLAVE" | gpg --batch --quiet --pinentry-mode loopback --passphrase-fd 0 -d -o "$tmp/restaurar.dump" "$nombre.gpg"
  URL="$PRUEBA_BASE" pg sh -c 'pg_restore --no-owner --no-acl --single-transaction --exit-on-error -d "$URL"' < "$tmp/restaurar.dump"
  # En renglones separados: si una consulta falla, el script se corta acá.
  despues=$(sql "$PRUEBA_BASE" "SELECT (SELECT count(*) FROM information_schema.tables WHERE table_schema='public')||' '||(SELECT count(*) FROM pacientes)||' '||(SELECT count(*) FROM turnos)||' '||(SELECT count(*) FROM pgmigrations)")
  read -r tablas pac tur mig <<< "$despues"; read -r pa ta <<< "$antes"
  esperadas=$(grep -c " TABLE public " "$tmp/lista")
  # La base sigue en uso mientras se copia: se admite 1 % de diferencia con lo contado antes.
  if [ "$tablas" -lt "$esperadas" ] || [ "$mig" -eq 0 ] || [ $((pac * 100)) -lt $((pa * 99)) ] || [ $((tur * 100)) -lt $((ta * 99)) ]; then
    etapa="comparar lo restaurado (tablas $tablas/$esperadas, pacientes $pac/$pa, turnos $tur/$ta)"; exit 1
  fi
  rest=true
  echo "Restauración probada: $tablas tablas, $pac pacientes, $tur turnos."
fi
echo "Copia lista: $nombre.gpg ($bytes bytes)"
