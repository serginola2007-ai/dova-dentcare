/* Cifrado de secretos guardados en la base (tokens y claves de servicios externos).
   AES-256-GCM. La clave sale de DOVA_CLAVE_SECRETOS (32 bytes en hex o base64); si no está,
   se deriva de JWT_SECRET (cambiar JWT_SECRET obliga a volver a cargar los secretos).
   Al leer se prueban las dos: agregar DOVA_CLAVE_SECRETOS después no pierde lo ya guardado.
   En la base queda "v1:<iv>:<tag>:<cifrado>" en base64; nunca el texto. */
const crypto = require('crypto');

const derivada = () => crypto.createHash('sha256').update(`dova-secretos|${process.env.JWT_SECRET || ''}`).digest();
function propia() {
  const k = process.env.DOVA_CLAVE_SECRETOS;
  if (k) {
    const b = /^[0-9a-fA-F]{64}$/.test(k) ? Buffer.from(k, 'hex') : Buffer.from(k, 'base64');
    if (b.length === 32) return b;
  }
  return null;
}
const clave = () => propia() || derivada();

function cifrar(texto) {
  if (texto === null || texto === undefined || texto === '') return null;
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', clave(), iv);
  const datos = Buffer.concat([c.update(String(texto), 'utf8'), c.final()]);
  return `v1:${iv.toString('base64')}:${c.getAuthTag().toString('base64')}:${datos.toString('base64')}`;
}

// Devuelve el texto, o null si no hay o no se puede descifrar (clave cambiada).
function descifrar(guardado) {
  if (!guardado || typeof guardado !== 'string' || !guardado.startsWith('v1:')) return null;
  const [, iv, tag, datos] = guardado.split(':');
  for (const k of [propia(), derivada()].filter(Boolean)) {
    try {
      const d = crypto.createDecipheriv('aes-256-gcm', k, Buffer.from(iv, 'base64'));
      d.setAuthTag(Buffer.from(tag, 'base64'));
      return Buffer.concat([d.update(Buffer.from(datos, 'base64')), d.final()]).toString('utf8');
    } catch (_e) { /* se prueba con la otra */ }
  }
  return null;
}
// Hay algo guardado pero no se puede leer: cambió la clave y hay que volver a cargarlo.
const ilegible = (guardado) => !!guardado && descifrar(guardado) === null;

// "EAAG…x9Qz": para mostrar que hay un secreto cargado sin mostrarlo.
const enmascarar = (t) => (t ? `${'•'.repeat(6)}${String(t).slice(-4)}` : null);

module.exports = { cifrar, descifrar, ilegible, enmascarar };
