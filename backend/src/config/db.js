const { Pool, types } = require('pg');
const { AsyncLocalStorage } = require('async_hooks');

// Las columnas DATE (sin hora) se devuelven como texto 'AAAA-MM-DD'. Por
// defecto `pg` las convierte a un Date a medianoche del huso del servidor, y
// al serializarlas a JSON (UTC) un navegador en Paraguay (UTC-3/-4) las
// mostraba UN DÍA ANTES. Un día calendario no tiene huso horario: se deja
// como texto de punta a punta.
types.setTypeParser(1082, (v) => v);

// Cifrado de la conexión: ver config/ssl.js.
const { opcionesSSL, sinSslmode } = require('./ssl');

// Huso horario de la clínica para la base: "hoy" (current_date, now()::date)
// tiene que ser el día de Paraguay, no el de UTC. Sin esto, en un servidor en
// UTC después de las 21 h la base ya estaría en "mañana".
const HUSO = process.env.DOVA_TZ || 'America/Asuncion';

const pool = new Pool({
  connectionString: sinSslmode(process.env.DATABASE_URL),
  max: Math.min(100, Math.max(5, Number(process.env.DB_CONEXIONES) || 10)), // por instancia
  connectionTimeoutMillis: 10000, // si la base no contesta, se avisa en 10 s en vez de esperar sin fin
  ssl: opcionesSSL(process.env.DATABASE_URL),
  // jit=off: Postgres compilaba consultas chicas y tardaba más en compilar que en responder (720 ms → 30 ms en indicadores).
  options: `-c TimeZone=${HUSO} -c jit=off`,
});

pool.on('error', (err) => {
  console.error('[db] Error inesperado en cliente de PostgreSQL inactivo', err);
});

// Transacción en curso del pedido actual (si la hay). Todas las consultas
// del sistema pasan por query(); si el código corre dentro de conCandado(),
// usan esa misma conexión y quedan dentro de la misma transacción.
const contexto = new AsyncLocalStorage();

async function query(text, params) {
  const actual = contexto.getStore();
  // Algo que quedó corriendo sin esperar (un aviso push) después del COMMIT va por el pool: esa conexión ya es de otro pedido.
  return (actual && actual.client ? actual.client : pool).query(text, params);
}

/* Ejecuta fn() en una transacción, con candados exclusivos sobre las claves
   indicadas (ej. 'turno:1:5:2026-10-01'). Dos pedidos simultáneos con una
   misma clave se atienden uno detrás del otro: el segundo ve lo que guardó
   el primero, así "verificar y después guardar" deja de poder duplicarse.
   Si fn() lanza un error, se deshace todo. Anidable: dentro de otro
   conCandado reutiliza la transacción y solo suma candados. */
async function conCandado(claves, fn) {
  const lista = [...new Set((Array.isArray(claves) ? claves : [claves]).filter(Boolean).map(String))].sort();
  const actual = contexto.getStore();
  if (actual && actual.client) {
    for (const k of lista) await actual.client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [k]);
    return fn();
  }
  const client = await pool.connect();
  const tienda = { client, despues: [] };
  try {
    await client.query('BEGIN');
    for (const k of lista) await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [k]);
    const r = await contexto.run(tienda, fn);
    // Si adentro se atajó un error de SQL, Postgres responde ROLLBACK al COMMIT sin avisar: nada se guardó.
    const fin = await client.query('COMMIT');
    if (fin.command === 'ROLLBACK') throw new Error('La operación no se guardó: hubo un error de base dentro de la transacción');
    for (const f of tienda.despues) { try { f(); } catch (e) { console.error('[db] después de guardar:', e.message); } }
    return r;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    tienda.client = null;
    client.release();
  }
}

/* Lo que depende de datos ya guardados (vaciar una memoria, cortar una conexión): dentro de una transacción
   espera al COMMIT. Antes de eso, otro pedido volvería a llenar la memoria con el dato viejo. */
function alConfirmar(fn) {
  const actual = contexto.getStore();
  if (actual && actual.client) actual.despues.push(fn); else fn();
}

async function getClient() {
  return pool.connect();
}

module.exports = { pool, query, getClient, conCandado, alConfirmar };
