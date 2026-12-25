/* Conexión cifrada con PostgreSQL (la usan la app, el tiempo real y el seed).
     Base local                    sin SSL.
     Red interna del hosting       cifrada, sin validar el certificado: el nombre interno (dpg-xxxx-a, sin
                                   puntos) no puede tener un certificado público y el tráfico no sale a internet.
     Base remota por internet      cifrada Y con el certificado validado: sin eso, alguien en el medio podría
                                   hacerse pasar por la base y leer las historias clínicas.
   Variables:
     PGSSL_CA               certificado de la autoridad (texto PEM) si el proveedor usa una propia; siempre valida.
     PGSSL_SIN_VERIFICAR    "true" acepta cualquier certificado en una base remota. Solo mientras se consigue el CA.
     PGSSL                  "true" / "false" fuerza el uso de SSL. */
function host(url) { try { return new URL(url).hostname; } catch (_e) { return ''; } }
const esLocal = (h) => !h || ['localhost', '127.0.0.1', '::1', '[::1]'].includes(h);
const esInterno = (h) => !h.includes('.') || /\.(internal|local|railway\.internal|flycast)$/.test(h) || /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h);

let avisado = false;
function opcionesSSL(url, env = process.env) {
  const h = host(url);
  if (env.PGSSL === 'false') return false;
  if (env.PGSSL !== 'true' && (esLocal(h) || env.NODE_ENV !== 'production')) return false;
  if (env.PGSSL_CA) return { rejectUnauthorized: true, ca: env.PGSSL_CA.replace(/\\n/g, '\n') };
  if (esLocal(h) || esInterno(h)) return { rejectUnauthorized: false };
  if (env.PGSSL_SIN_VERIFICAR === 'true') {
    if (!avisado) { avisado = true; console.warn('[seguridad] PGSSL_SIN_VERIFICAR=true: no se comprueba la identidad de la base. Cargá PGSSL_CA y quitá esa variable.'); }
    return { rejectUnauthorized: false };
  }
  return { rejectUnauthorized: true };
}
// La librería pg deja que ?sslmode= de la dirección pise estas opciones: se saca para que mande una sola regla.
function sinSslmode(url) { try { const u = new URL(url); if (!u.searchParams.has('sslmode')) return url; u.searchParams.delete('sslmode'); return u.toString(); } catch (_e) { return url; } }

module.exports = { opcionesSSL, sinSslmode };
