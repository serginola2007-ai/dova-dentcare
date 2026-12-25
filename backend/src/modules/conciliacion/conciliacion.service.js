/* Conciliación bancaria: compara lo que dice el banco con los cobros y compras de DOVA.
   Regla de oro: DOVA sugiere y una persona confirma. Nada se registra ni se concilia solo:
     - «segura»: un único cobro posible por ese importe y fecha, que además no le sirve a otro movimiento, y el extracto nombra al paciente (nombre, apellido o C.I.);
     - «posible»: coincide el importe pero hay más de uno, o el extracto no dice de quién es.
   Lo que no está en DOVA se puede cargar como cobro eligiendo el paciente. */
const crypto = require('crypto');
const { query, conCandado } = require('../../config/db');
const { ApiError } = require('../../middlewares/error.middleware');
const { hoyIso } = require('../../utils/recurso');
const { fmtDia } = require('../../utils/mensajes');
const auditoria = require('../../utils/auditoria');
const pagos = require('../pagos/pagos.service');
const { normalizar } = require('../pacientes/pacientes.importar')._internos;
const extracto = require('./extracto');

const TZ = () => process.env.DOVA_TZ || 'America/Asuncion';
const VENTANA = 5; // días de diferencia que se aceptan entre el banco y DOVA (fines de semana, acreditación)
const gs = (n) => `Gs. ${Math.round(Number(n) || 0).toLocaleString('es-PY')}`;
const candado = (cid, fn) => conCandado(`conciliacion:${cid}`, fn);
const dias = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 86400000;
const entero = (v, que) => { const n = Number(v); if (!Number.isInteger(n) || n <= 0 || n > 2147483647) throw new ApiError(400, `${que} inválido`); return n; };
const registrar = (cid, u, accion, id, detalle) => auditoria.registrar({ clinicaId: cid, usuarioId: u.id, usuarioNombre: u.nombre, accion, modulo: 'conciliacion', entidadId: id, detalle });

function conHuella(cuenta, movimientos) {
  const veces = new Map();
  return movimientos.map((m) => {
    const huella = crypto.createHash('sha256').update([normalizar(cuenta), m.fecha, m.importe.toFixed(2), normalizar(m.descripcion), normalizar(m.referencia)].join('|')).digest('hex');
    const repeticion = (veces.get(huella) || 0) + 1; veces.set(huella, repeticion);
    return { ...m, huella, repeticion };
  });
}
async function cargar(clinicaId, archivo, d, usuario) {
  const cuenta = String((d && d.cuenta) || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (cuenta.length < 2) throw new ApiError(400, 'Escribí de qué cuenta es el extracto (por ejemplo «Ueno, cuenta corriente»)');
  // Alcanza con el nombre del banco: el número completo de la cuenta no hace falta y no conviene guardarlo.
  const { movimientos, errores } = await extracto.leer(archivo); const filas = conHuella(cuenta, movimientos);
  const ya = new Set((await query('SELECT huella || repeticion AS k FROM extracto_movimientos WHERE clinica_id=$1 AND huella = ANY($2)', [clinicaId, filas.map((f) => f.huella)])).rows.map((x) => x.k));
  const nuevos = filas.filter((f) => !ya.has(f.huella + f.repeticion)); const fechas = movimientos.map((m) => m.fecha).sort();
  const resumen = { leidos: movimientos.length, nuevos: nuevos.length, repetidos: movimientos.length - nuevos.length, errores: errores.slice(0, 50), cantidadErrores: errores.length, desde: fechas[0], hasta: fechas[fechas.length - 1],
    entradas: nuevos.filter((f) => f.importe > 0).reduce((a, f) => a + f.importe, 0), salidas: -nuevos.filter((f) => f.importe < 0).reduce((a, f) => a + f.importe, 0) };
  if (!d || d.modo !== 'guardar') return { modo: 'revisar', ...resumen, muestra: nuevos.slice(0, 8).map(({ fecha, descripcion, importe }) => ({ fecha, descripcion, importe })) };
  if (!nuevos.length) throw new ApiError(409, 'Todos los movimientos de este extracto ya estaban cargados');
  return candado(clinicaId, async () => {
    const e = await query('INSERT INTO extractos_bancarios (clinica_id, cuenta, archivo, desde, hasta, creado_por) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id', [clinicaId, cuenta, String(archivo.originalname || '').replace(/[^\p{L}\p{N} ._-]/gu, '').slice(0, 160), resumen.desde, resumen.hasta, usuario.id]);
    const r = await query(`INSERT INTO extracto_movimientos (clinica_id, extracto_id, cuenta, fecha, descripcion, referencia, importe, huella, repeticion)
      SELECT $1,$2,$3, x.fecha::date, x.descripcion, x.referencia, x.importe::numeric, x.huella, x.repeticion::int FROM jsonb_to_recordset($4::jsonb) AS x(fecha text, descripcion text, referencia text, importe text, huella text, repeticion text)
      ON CONFLICT (clinica_id, huella, repeticion) DO NOTHING`, [clinicaId, e.rows[0].id, cuenta, JSON.stringify(nuevos)]);
    if (!r.rowCount) throw new ApiError(409, 'Todos los movimientos de este extracto ya estaban cargados');
    await registrar(clinicaId, usuario, 'cargar_extracto', e.rows[0].id, { cuenta, nuevos: r.rowCount, desde: resumen.desde, hasta: resumen.hasta });
    return { modo: 'guardar', ...resumen, nuevos: r.rowCount, extractoId: e.rows[0].id };
  });
}

// Cobros que no son en efectivo y todavía no están conciliados.
const COBROS = `SELECT pg.id, pg.monto::float AS monto, pg.metodo, (pg.fecha AT TIME ZONE $2)::date::text AS fecha, pg.paciente_id AS "pacienteId", p.nombre, p.apellido, p.ci, COALESCE(pg.concepto,'') AS concepto
  FROM pagos pg JOIN pacientes p ON p.id=pg.paciente_id WHERE pg.clinica_id=$1 AND pg.estado='pagado' AND pg.metodo<>'efectivo' AND NOT EXISTS (SELECT 1 FROM conciliacion_vinculos v WHERE v.pago_id=pg.id)`;
const COMPRAS = `SELECT c.id, c.total::float AS monto, c.fecha::text AS fecha, pr.nombre AS proveedor FROM compras c LEFT JOIN proveedores pr ON pr.id=c.proveedor_id
  WHERE c.clinica_id=$1 AND c.estado='confirmada' AND NOT EXISTS (SELECT 1 FROM conciliacion_vinculos v WHERE v.compra_id=c.id)`;

// ¿El texto del banco nombra a esta persona? La C.I. completa, o el nombre y el apellido.
function nombra(texto, c) {
  const t = ` ${normalizar(texto)} `; const junto = t.replace(/ /g, '');
  if (c.ci && String(c.ci).replace(/\D/g, '').length >= 5 && new RegExp(`(^|\\D)${String(c.ci).replace(/\D/g, '')}(\\D|$)`).test(normalizar(texto).replace(/(\d) (?=\d{3}(\D|$))/g, '$1'))) return true;
  const palabras = (s) => normalizar(s).split(' ').filter((x) => x.length > 2);
  const alguna = (l) => l.some((x) => t.includes(` ${x} `));
  return junto.length > 0 && alguna(palabras(c.nombre)) && alguna(palabras(c.apellido));
}
const nombraProveedor = (texto, n) => { const l = normalizar(n).split(' ').filter((x) => x.length > 3); return l.length > 0 && l.some((x) => ` ${normalizar(texto)} `.includes(` ${x} `)); };

function sugerir(movs, cobros, compras) {
  const porMonto = (l) => l.reduce((m, x) => { const k = Math.round(x.monto * 100); if (!m.has(k)) m.set(k, []); m.get(k).push(x); return m; }, new Map());
  const C = porMonto(cobros); const K = porMonto(compras); const usos = new Map();
  for (const m of movs) {
    const texto = `${m.descripcion} ${m.referencia || ''}`; const entra = m.importe > 0;
    m.candidatos = ((entra ? C : K).get(Math.round(Math.abs(m.importe) * 100)) || []).filter((x) => dias(x.fecha, m.fecha) <= VENTANA)
      .map((x) => ({ tipo: entra ? 'cobro' : 'compra', id: x.id, monto: x.monto, fecha: x.fecha, quien: entra ? `${x.nombre} ${x.apellido}` : (x.proveedor || 'Compra sin proveedor'), detalle: entra ? x.concepto : '', pacienteId: x.pacienteId, nombrado: entra ? nombra(texto, x) : nombraProveedor(texto, x.proveedor || '') }))
      .sort((a, b) => b.nombrado - a.nombrado || dias(a.fecha, m.fecha) - dias(b.fecha, m.fecha) || a.id - b.id);
    for (const x of m.candidatos) { const k = x.tipo + x.id; usos.set(k, (usos.get(k) || 0) + 1); }
  }
  for (const m of movs) {
    const nom = m.candidatos.filter((x) => x.nombrado);
    // Segura: el extracto lo nombra, es el único nombrado y ningún otro movimiento podría ser ese mismo cobro.
    m.segura = nom.length === 1 && usos.get(nom[0].tipo + nom[0].id) === 1;
    m.candidatos = m.candidatos.slice(0, 12);
  }
  return movs;
}
const MOV = `m.id, m.cuenta, m.fecha::text AS fecha, m.descripcion, m.referencia, m.importe::float AS importe, m.estado, m.nota, m.resuelto_en AS "resueltoEn", u.nombre AS "resueltoPor", m.extracto_id AS "extractoId"`;

async function pendientes(clinicaId) {
  const movs = (await query(`SELECT ${MOV} FROM extracto_movimientos m LEFT JOIN usuarios u ON u.id=m.resuelto_por WHERE m.clinica_id=$1 AND m.estado='pendiente' ORDER BY m.fecha DESC, m.id DESC`, [clinicaId])).rows;
  if (!movs.length) return movs;
  const f = movs.map((m) => m.fecha).sort(); const rango = [f[0], f[f.length - 1]];
  const cobros = (await query(`${COBROS} AND pg.fecha >= ($3::date - ${VENTANA + 1}) AND pg.fecha < ($4::date + ${VENTANA + 2})`, [clinicaId, TZ(), ...rango])).rows;
  const compras = (await query(`${COMPRAS} AND c.fecha BETWEEN $2::date - ${VENTANA} AND $3::date + ${VENTANA}`, [clinicaId, ...rango])).rows;
  return sugerir(movs, cobros, compras);
}
async function vinculosDe(clinicaId, ids) {
  if (!ids.length) return new Map();
  const r = await query(`SELECT v.movimiento_id, v.pago_id, v.compra_id, pg.estado, COALESCE(pg.monto, c.total)::float AS monto, COALESCE(p.nombre || ' ' || p.apellido, pr.nombre, 'Compra') AS quien, pg.paciente_id
    FROM conciliacion_vinculos v JOIN extracto_movimientos m ON m.id=v.movimiento_id AND m.clinica_id=$1 LEFT JOIN pagos pg ON pg.id=v.pago_id LEFT JOIN pacientes p ON p.id=pg.paciente_id LEFT JOIN compras c ON c.id=v.compra_id LEFT JOIN proveedores pr ON pr.id=c.proveedor_id
    WHERE v.movimiento_id = ANY($2::int[]) ORDER BY v.id`, [clinicaId, ids]);
  const out = new Map(); for (const x of r.rows) { if (!out.has(x.movimiento_id)) out.set(x.movimiento_id, []); out.get(x.movimiento_id).push({ tipo: x.pago_id ? 'cobro' : 'compra', id: x.pago_id || x.compra_id, monto: x.monto, quien: x.quien, pacienteId: x.paciente_id, anulado: x.estado === 'anulado' }); }
  return out;
}
async function resumen(clinicaId) {
  const [t, sin, ext] = [
    (await query(`SELECT count(*) FILTER (WHERE estado='pendiente')::int AS pendientes, COALESCE(sum(importe) FILTER (WHERE estado='pendiente' AND importe>0),0)::float AS "entradasPendientes",
        count(*) FILTER (WHERE estado='conciliado')::int AS conciliados, (SELECT count(DISTINCT v.movimiento_id)::int FROM conciliacion_vinculos v JOIN extracto_movimientos mm ON mm.id=v.movimiento_id JOIN pagos pg ON pg.id=v.pago_id WHERE mm.clinica_id=$1 AND pg.estado='anulado') AS "conAnulado" FROM extracto_movimientos WHERE clinica_id=$1`, [clinicaId])).rows[0],
    // Cobros por transferencia, tarjeta o QR que el banco no muestra, dentro de los días que cubren los extractos.
    (await query(`${COBROS} AND EXISTS (SELECT 1 FROM extractos_bancarios e WHERE e.clinica_id=$1 AND (pg.fecha AT TIME ZONE $2)::date BETWEEN e.desde AND e.hasta - 2) ORDER BY pg.fecha DESC`, [clinicaId, TZ()])).rows,
    (await query(`SELECT e.id, e.cuenta, e.archivo, e.desde::text, e.hasta::text, e.creado_en AS "creadoEn", u.nombre AS "creadoPor", count(m.id)::int AS movimientos, count(m.id) FILTER (WHERE m.estado='pendiente')::int AS pendientes
        FROM extractos_bancarios e LEFT JOIN extracto_movimientos m ON m.extracto_id=e.id LEFT JOIN usuarios u ON u.id=e.creado_por WHERE e.clinica_id=$1 GROUP BY e.id, u.nombre ORDER BY e.creado_en DESC`, [clinicaId])).rows,
  ];
  return { ...t, sinBanco: sin.map((x) => ({ id: x.id, fecha: x.fecha, monto: x.monto, metodo: x.metodo, paciente: `${x.nombre} ${x.apellido}`, pacienteId: x.pacienteId, concepto: x.concepto })), totalSinBanco: sin.reduce((a, x) => a + x.monto, 0), extractos: ext };
}
async function listar(clinicaId, q = {}) {
  const estado = q.estado || 'pendiente';
  if (!['pendiente', 'conciliado', 'aparte'].includes(estado)) throw new ApiError(400, 'Estado inválido');
  if (estado === 'pendiente') { const items = await pendientes(clinicaId); return { items, seguras: items.filter((m) => m.segura).length }; }
  const items = (await query(`SELECT ${MOV} FROM extracto_movimientos m LEFT JOIN usuarios u ON u.id=m.resuelto_por WHERE m.clinica_id=$1 AND m.estado=$2 ORDER BY m.fecha DESC, m.id DESC`, [clinicaId, estado])).rows;
  const v = await vinculosDe(clinicaId, items.map((x) => x.id));
  return { items: items.map((x) => ({ ...x, vinculos: v.get(x.id) || [] })), seguras: 0 };
}

async function mov(clinicaId, id, estado = 'pendiente') {
  const m = (await query(`SELECT ${MOV} FROM extracto_movimientos m LEFT JOIN usuarios u ON u.id=m.resuelto_por WHERE m.clinica_id=$1 AND m.id=$2`, [clinicaId, entero(id, 'Movimiento')])).rows[0];
  if (!m) throw new ApiError(404, 'Movimiento no encontrado');
  if (estado && m.estado !== estado) throw new ApiError(409, 'Otra persona ya resolvió este movimiento. Actualizá la lista.');
  return m;
}
async function vincular(clinicaId, m, tipo, ids, nota, usuario) {
  if ((tipo === 'cobro') !== (m.importe > 0)) throw new ApiError(400, m.importe > 0 ? 'Una entrada del banco se concilia con cobros' : 'Una salida del banco se concilia con compras');
  const tabla = tipo === 'cobro' ? COBROS : COMPRAS; const k = tipo === 'cobro' ? 'pg.id' : 'c.id'; const base = tipo === 'cobro' ? [clinicaId, TZ()] : [clinicaId];
  const r = (await query(`${tabla} AND ${k} = ANY($${base.length + 1}::int[])`, [...base, ids])).rows;
  if (r.length !== ids.length) throw new ApiError(409, `Alguno de los ${tipo === 'cobro' ? 'cobros' : 'movimientos de compra'} no existe, se anuló o ya está conciliado con otro movimiento`);
  const dif = Math.round((Math.abs(m.importe) - r.reduce((a, x) => a + x.monto, 0)) * 100) / 100;
  // Con tarjeta el banco acredita menos (comisión): se acepta, pero escribiendo el motivo.
  if (dif && !nota) throw new ApiError(409, `No suma lo mismo: el banco dice ${gs(Math.abs(m.importe))} y lo elegido, ${gs(Math.abs(m.importe) - dif)}. Si está bien (por ejemplo, la comisión de la tarjeta), escribí el motivo.`, { codigo: 'DIFERENCIA', diferencia: dif });
  await query(`INSERT INTO conciliacion_vinculos (movimiento_id, ${tipo === 'cobro' ? 'pago_id' : 'compra_id'}) SELECT $1, unnest($2::int[])`, [m.id, ids]);
  await query("UPDATE extracto_movimientos SET estado='conciliado', nota=$2, resuelto_por=$3, resuelto_en=now() WHERE id=$1", [m.id, dif ? `Diferencia de ${gs(dif)}: ${nota}`.slice(0, 300) : (nota || null), usuario.id]);
  await registrar(clinicaId, usuario, 'conciliar_movimiento', m.id, { tipo, ids, importe: m.importe, diferencia: dif || undefined });
}
const texto = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 220) : '');
async function conciliar(clinicaId, id, d, usuario) {
  if (!['cobro', 'compra'].includes(d.tipo)) throw new ApiError(400, 'Elegí con qué se concilia');
  if (!Array.isArray(d.ids) || !d.ids.length || d.ids.length > 200) throw new ApiError(400, 'Elegí al menos uno');
  const ids = [...new Set(d.ids.map((x) => entero(x, 'Registro')))];
  await candado(clinicaId, async () => vincular(clinicaId, await mov(clinicaId, id), d.tipo, ids, texto(d.nota), usuario));
  return { ok: true };
}
// Confirma de una vez solo las que la persona vio en pantalla y siguen siendo seguras ahora.
async function conciliarSeguras(clinicaId, d, usuario) {
  if (!Array.isArray(d.pares) || !d.pares.length || d.pares.length > 5000) throw new ApiError(400, 'No hay coincidencias para confirmar');
  const pedidas = new Map(d.pares.map((x) => [entero(x && x.movimientoId, 'Movimiento'), `${x.tipo}${entero(x.id, 'Registro')}`]));
  return candado(clinicaId, async () => {
    const l = (await pendientes(clinicaId)).filter((m) => m.segura && pedidas.get(m.id) === m.candidatos[0].tipo + m.candidatos[0].id);
    for (const m of l) await vincular(clinicaId, m, m.candidatos[0].tipo, [m.candidatos[0].id], '', usuario);
    return { conciliados: l.length, omitidos: pedidas.size - l.length };
  });
}
// Entró plata al banco y en DOVA nadie la cargó: se registra el cobro y queda conciliado, todo junto.
async function cobrar(clinicaId, id, d, usuario) {
  return candado(clinicaId, async () => {
    const m = await mov(clinicaId, id);
    if (m.importe <= 0) throw new ApiError(400, 'Solo una entrada del banco se puede cargar como cobro');
    // Si ya hay un cobro igual de ese paciente en esos días, lo más probable es que sea el mismo.
    const igual = (await query(`${COBROS} AND pg.paciente_id=$3 AND pg.monto=$4 AND (pg.fecha AT TIME ZONE $2)::date BETWEEN $5::date - ${VENTANA} AND $5::date + ${VENTANA} LIMIT 1`, [clinicaId, TZ(), entero(d.pacienteId, 'Paciente'), m.importe, m.fecha])).rows[0];
    if (igual && d.esOtro !== true) throw new ApiError(409, `Ese paciente ya tiene un cobro por ${gs(igual.monto)} del ${fmtDia(igual.fecha)} sin conciliar. Si es el mismo, conciliá ese en lugar de cargar otro.`, { codigo: 'YA_COBRADO', pagoId: igual.id });
    const p = await pagos.crear(clinicaId, { pacienteId: d.pacienteId, monto: m.importe, metodo: d.metodo || 'transferencia', cuotaId: d.cuotaId ? entero(d.cuotaId, 'Cuota') : undefined, presupuestoId: d.presupuestoId ? entero(d.presupuestoId, 'Presupuesto') : undefined, concepto: texto(d.concepto).slice(0, 150) || `Transferencia del ${fmtDia(m.fecha)}` }, usuario);
    if (p.metodo === 'efectivo') throw new ApiError(400, 'Lo que entró al banco no puede ser un cobro en efectivo');
    await vincular(clinicaId, m, 'cobro', [p.id], '', usuario);
    return { pagoId: p.id };
  });
}
async function aparte(clinicaId, id, d, usuario) {
  const nota = texto(d.nota); if (nota.length < 3) throw new ApiError(400, 'Escribí qué es (por ejemplo «Comisión del banco» o «Pago de alquiler»)');
  return candado(clinicaId, async () => {
    const m = await mov(clinicaId, id);
    await query("UPDATE extracto_movimientos SET estado='aparte', nota=$2, resuelto_por=$3, resuelto_en=now() WHERE id=$1", [m.id, nota, usuario.id]);
    await registrar(clinicaId, usuario, 'movimiento_aparte', m.id, { importe: m.importe, nota }); return { ok: true };
  });
}
// Vuelve a pendiente. No borra el cobro: si estaba mal, se anula desde la ficha.
async function deshacer(clinicaId, id, usuario) {
  return candado(clinicaId, async () => {
    const m = await mov(clinicaId, id, null); if (m.estado === 'pendiente') throw new ApiError(409, 'Este movimiento ya está pendiente');
    const v = (await query('DELETE FROM conciliacion_vinculos WHERE movimiento_id=$1 RETURNING pago_id, compra_id', [m.id])).rows;
    await query("UPDATE extracto_movimientos SET estado='pendiente', nota=NULL, resuelto_por=NULL, resuelto_en=NULL WHERE id=$1", [m.id]);
    await registrar(clinicaId, usuario, 'deshacer_conciliacion', m.id, { antes: m.estado, nota: m.nota || undefined, vinculos: v }); return { ok: true };
  });
}
// Un extracto cargado por error se quita solo si nada de él se concilió.
async function quitar(clinicaId, id, usuario) {
  return candado(clinicaId, async () => {
    const n = entero(id, 'Extracto'); const e = (await query("SELECT e.cuenta, (SELECT count(*)::int FROM extracto_movimientos m WHERE m.extracto_id=e.id AND m.estado<>'pendiente') AS resueltos FROM extractos_bancarios e WHERE e.clinica_id=$1 AND e.id=$2", [clinicaId, n])).rows[0];
    if (!e) throw new ApiError(404, 'Extracto no encontrado');
    if (e.resueltos) throw new ApiError(409, `Ya hay ${e.resueltos} movimiento${e.resueltos === 1 ? '' : 's'} resuelto${e.resueltos === 1 ? '' : 's'} de este extracto. Deshacelos primero.`);
    await query('DELETE FROM extractos_bancarios WHERE id=$1 AND clinica_id=$2', [n, clinicaId]); await registrar(clinicaId, usuario, 'quitar_extracto', n, { cuenta: e.cuenta }); return { ok: true };
  });
}
// Buscar a mano entre los cobros (o compras) sin conciliar: por nombre o C.I., hasta 60 días alrededor.
async function buscar(clinicaId, id, q) {
  const m = await mov(clinicaId, id, null); const t = normalizar(String(q.texto || '').slice(0, 80)).split(' ').filter(Boolean); const entra = m.importe > 0;
  const r = entra ? (await query(`${COBROS} AND pg.fecha BETWEEN $3::date - 60 AND $3::date + 60 ORDER BY abs(pg.monto - $4), abs(extract(epoch FROM pg.fecha - $3::date))`, [clinicaId, TZ(), m.fecha, m.importe])).rows
    : (await query(`${COMPRAS} AND c.fecha BETWEEN $2::date - 60 AND $2::date + 60 ORDER BY abs(c.total - $3), abs(c.fecha - $2::date)`, [clinicaId, m.fecha, -m.importe])).rows;
  const l = r.filter((x) => { const n = normalizar(entra ? `${x.nombre} ${x.apellido} ${x.ci || ''}` : x.proveedor); return t.every((p) => n.includes(p)); });
  return { hoy: hoyIso(), total: l.length, items: l.slice(0, 60).map((x) => ({ tipo: entra ? 'cobro' : 'compra', id: x.id, monto: x.monto, fecha: x.fecha, quien: entra ? `${x.nombre} ${x.apellido}` : (x.proveedor || 'Compra sin proveedor'), detalle: entra ? x.concepto : '', metodo: x.metodo })) };
}
module.exports = { cargar, listar, resumen, conciliar, conciliarSeguras, cobrar, aparte, deshacer, quitar, buscar, _internos: { nombra, sugerir, conHuella } };
