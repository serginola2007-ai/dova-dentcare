/* Factura electrónica (SIFEN / e-Kuatia, Manual Técnico v150) por clínica.

   Flujo de una factura electrónica:
   1. facturacion.crear la guarda (tipo factura_fiscal, serie propia) con sifen_estado 'pendiente'.
   2. emitir(): arma el XML (facturacionelectronicapy-xmlgen), lo firma con el certificado de la
      clínica, agrega el QR y lo manda al SIFEN (recepción sincrónica).
      Aprobado → 'aprobado' · Rechazado → 'rechazado' (con el motivo; se corrige y se reenvía) ·
      sin conexión → queda 'pendiente' y se reintenta solo (hay 72 h para transmitir).
   3. Anular una aprobada = evento de cancelación (48 h). Una que nunca se aprobó libera su
      número con un evento de inutilización.
   Secretos (CSC, certificado y su clave) cifrados con utils/secretos.js; nunca salen del servidor. */
const crypto = require('crypto');
const { query, conCandado } = require('../../config/db');
const { ApiError } = require('../../middlewares/error.middleware');
const auditoria = require('../../utils/auditoria');
const secretos = require('../../utils/secretos');
const certificado = require('./certificado');
const firma = require('./firma');
const qr = require('./qr');
const cliente = require('./cliente');

const xmlgen = () => { const m = require('facturacionelectronicapy-xmlgen'); return m.default || m; };
const constantes = () => require('facturacionelectronicapy-xmlgen/dist/services/constants.service').default;
const TEXTO_PRUEBA = 'DE generado en ambiente de prueba - sin valor comercial ni fiscal';
const HORAS_CANCELAR = 48;
const MAX_INTENTOS = 12;

// Hora de Paraguay en formato AAAA-MM-DDTHH:MM:SS (el SIFEN rechaza fechas "en el futuro").
function ahoraPy(fecha = null) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: process.env.DOVA_TZ || 'America/Asuncion', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
    .formatToParts(new Date()).map((x) => [x.type, x.value]));
  const hora = `${p.hour === '24' ? '00' : p.hour}:${p.minute}:${p.second}`;
  return `${fecha || `${p.year}-${p.month}-${p.day}`}T${hora}`;
}
const dId = () => String(Date.now()).slice(-15);
const rucPartes = (ruc) => { const m = String(ruc || '').replace(/\s/g, '').match(/^(\d{3,9})-(\d)$/); return m ? { numero: m[1], dv: m[2] } : null; };

// ------------------------------------------------------------- configuración
async function cfgCompleta(clinicaId) {
  const r = await query('SELECT * FROM facturacion_config WHERE clinica_id=$1', [clinicaId]);
  return r.rows[0] || null;
}

function faltantes(c) {
  if (!c) return ['Datos de facturación'];
  const f = [];
  if (!rucPartes(c.ruc)) f.push('RUC con dígito verificador (ej.: 80012345-6)');
  if (!c.razon_social) f.push('Razón social');
  if (!/^\d{8}$/.test(String(c.timbrado || ''))) f.push('Timbrado electrónico (8 números)');
  if (!c.timbrado_inicio) f.push('Inicio de vigencia del timbrado');
  if (![1, 2].includes(c.sifen_tipo_contribuyente)) f.push('Tipo de contribuyente');
  if (!c.sifen_actividad_codigo || !c.actividad_economica) f.push('Actividad económica (código y descripción)');
  if (!c.direccion) f.push('Dirección');
  if (!c.sifen_departamento || !c.sifen_distrito || !c.sifen_ciudad) f.push('Departamento, distrito y ciudad');
  if (!c.sifen_id_csc || !c.sifen_csc) f.push('ID y código de seguridad (CSC)');
  else if (secretos.ilegible(c.sifen_csc)) f.push('Código de seguridad CSC (volver a cargarlo: cambió la clave de cifrado del servidor)');
  if (!c.sifen_certificado) f.push('Certificado digital');
  else if (secretos.ilegible(c.sifen_certificado) || secretos.ilegible(c.sifen_certificado_clave)) f.push('Certificado digital (volver a cargarlo: cambió la clave de cifrado del servidor)');
  else if (c.sifen_cert_vence && String(c.sifen_cert_vence instanceof Date ? c.sifen_cert_vence.toISOString() : c.sifen_cert_vence).slice(0, 10) < ahoraPy().slice(0, 10)) f.push('Certificado digital vigente (el cargado venció)');
  return f;
}

async function estado(clinicaId) {
  await require('../facturacion/facturacion.service').obtenerConfig(clinicaId); // asegura la fila
  const c = await cfgCompleta(clinicaId);
  const falta = faltantes(c);
  const f = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v || null);
  return {
    activo: c.modo_emision === 'electronico',
    listo: !falta.length,
    faltantes: falta,
    ambiente: c.sifen_ambiente,
    ruc: c.ruc, razonSocial: c.razon_social, timbrado: c.timbrado, timbradoInicio: f(c.timbrado_inicio), timbradoVence: f(c.timbrado_vence),
    establecimiento: c.establecimiento, puntoExpedicion: c.punto_expedicion,
    tipoContribuyente: c.sifen_tipo_contribuyente, tipoRegimen: c.sifen_tipo_regimen,
    actividadCodigo: c.sifen_actividad_codigo, actividadDescripcion: c.actividad_economica,
    direccion: c.direccion, numeroCasa: c.sifen_numero_casa, departamento: c.sifen_departamento, distrito: c.sifen_distrito, ciudad: c.sifen_ciudad,
    idCsc: c.sifen_id_csc, csc: c.sifen_csc ? secretos.enmascarar(secretos.descifrar(c.sifen_csc)) : null,
    certificado: c.sifen_certificado ? { titular: c.sifen_cert_titular, vence: f(c.sifen_cert_vence) } : null,
    activadoEn: c.sifen_activado_en,
  };
}

function geografia() {
  const k = constantes();
  return { departamentos: k.departamentos, distritos: k.distritos, ciudades: k.ciudades };
}

async function guardar(clinicaId, d, usuario) {
  await estado(clinicaId);
  const sets = []; const params = [clinicaId]; const cambios = [];
  const poner = (col, v) => { params.push(v); sets.push(`${col}=$${params.length}`); cambios.push(col); };
  const k = constantes();
  if (d.ambiente !== undefined) { if (!['test', 'prod'].includes(d.ambiente)) throw new ApiError(400, 'Ambiente: pruebas o producción'); poner('sifen_ambiente', d.ambiente); }
  if (d.tipoContribuyente !== undefined) { const v = Number(d.tipoContribuyente); if (![1, 2].includes(v)) throw new ApiError(400, 'Tipo de contribuyente: persona física o jurídica'); poner('sifen_tipo_contribuyente', v); }
  if (d.tipoRegimen !== undefined) {
    const v = d.tipoRegimen === null || d.tipoRegimen === '' ? null : Number(d.tipoRegimen);
    if (v !== null && !k.tiposRegimenes.some((x) => x.codigo === v)) throw new ApiError(400, 'Régimen no válido');
    poner('sifen_tipo_regimen', v);
  }
  if (d.actividadCodigo !== undefined) { const v = String(d.actividadCodigo || '').trim(); if (v && !/^\d{2,8}$/.test(v)) throw new ApiError(400, 'El código de actividad económica son solo números (ej.: 86202)'); poner('sifen_actividad_codigo', v || null); }
  if (d.actividadDescripcion !== undefined) poner('actividad_economica', String(d.actividadDescripcion || '').trim().slice(0, 200) || null);
  if (d.numeroCasa !== undefined) { const v = String(d.numeroCasa || '').trim(); if (v && !/^\d{1,6}$/.test(v)) throw new ApiError(400, 'Número de casa: solo números (0 si no tiene)'); poner('sifen_numero_casa', v || null); }
  if (d.timbradoInicio !== undefined) { const v = d.timbradoInicio ? String(d.timbradoInicio).slice(0, 10) : null; if (v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new ApiError(400, 'Fecha de inicio del timbrado inválida'); poner('timbrado_inicio', v); }
  if (d.departamento !== undefined || d.distrito !== undefined || d.ciudad !== undefined) {
    const dep = Number(d.departamento); const dis = Number(d.distrito); const ciu = Number(d.ciudad);
    if (!k.departamentos.some((x) => x.codigo === dep)) throw new ApiError(400, 'Departamento no válido');
    if (!k.distritos.some((x) => x.codigo === dis && x.departamento === dep)) throw new ApiError(400, 'El distrito no corresponde al departamento');
    if (!k.ciudades.some((x) => x.codigo === ciu && x.distrito === dis)) throw new ApiError(400, 'La ciudad no corresponde al distrito');
    poner('sifen_departamento', dep); poner('sifen_distrito', dis); poner('sifen_ciudad', ciu);
  }
  if (d.idCsc !== undefined) { const v = String(d.idCsc || '').trim(); if (v && !/^\d{1,4}$/.test(v)) throw new ApiError(400, 'El ID del CSC son hasta 4 números (ej.: 0001)'); poner('sifen_id_csc', v ? v.padStart(4, '0') : null); }
  if (d.csc !== undefined && String(d.csc).trim() && !/^•/.test(String(d.csc))) {
    const v = String(d.csc).trim();
    if (!/^[A-Za-z0-9]{16,64}$/.test(v)) throw new ApiError(400, 'El CSC no es válido (letras y números, como lo da Marangatu)');
    poner('sifen_csc', secretos.cifrar(v));
  }
  if (!sets.length) return estado(clinicaId);
  params.push(usuario.id);
  await query(`UPDATE facturacion_config SET ${sets.join(', ')}, actualizado_en=now(), actualizado_por=$${params.length} WHERE clinica_id=$1`, params);
  await auditoria.registrar({ clinicaId, usuarioId: usuario.id, usuarioNombre: usuario.nombre, accion: 'configurar_sifen', modulo: 'facturacion', entidadId: 'sifen', detalle: { campos: cambios.map((c) => (c === 'sifen_csc' ? 'sifen_csc (cambiado)' : c)) } });
  return estado(clinicaId);
}

async function subirCertificado(clinicaId, archivo, clave, usuario) {
  if (!archivo || !archivo.buffer || !archivo.buffer.length) throw new ApiError(400, 'Elegí el archivo del certificado (.p12 o .pfx)');
  if (archivo.buffer.length > 50 * 1024) throw new ApiError(400, 'El certificado es demasiado grande');
  const b64 = archivo.buffer.toString('base64');
  const c = certificado.leer(b64, clave);
  if (c.vence < ahoraPy().slice(0, 10)) throw new ApiError(400, `El certificado venció el ${c.vence}`);
  const cfg = await cfgCompleta(clinicaId);
  const rucCfg = rucPartes(cfg && cfg.ruc);
  const aviso = c.ruc && rucCfg && !String(c.ruc).startsWith(rucCfg.numero) ? `El certificado parece ser del RUC ${c.ruc}, distinto del RUC cargado (${cfg.ruc}). Revisá que sea el de la clínica.` : null;
  await query(`UPDATE facturacion_config SET sifen_certificado=$2, sifen_certificado_clave=$3, sifen_cert_titular=$4, sifen_cert_vence=$5, actualizado_en=now(), actualizado_por=$6 WHERE clinica_id=$1`,
    [clinicaId, secretos.cifrar(b64), secretos.cifrar(String(clave || '')), String(c.titular || '').slice(0, 250), c.vence, usuario.id]);
  await auditoria.registrar({ clinicaId, usuarioId: usuario.id, usuarioNombre: usuario.nombre, accion: 'certificado_sifen', modulo: 'facturacion', entidadId: 'sifen', detalle: { titular: c.titular, vence: c.vence } });
  return { ...(await estado(clinicaId)), aviso };
}

async function certDe(c) {
  if (!c.sifen_certificado) throw new ApiError(400, 'Falta cargar el certificado digital');
  if (secretos.ilegible(c.sifen_certificado) || secretos.ilegible(c.sifen_certificado_clave)) throw new ApiError(400, 'No se puede leer el certificado digital guardado: hay que volver a cargarlo en Facturación → Configuración.');
  return certificado.leer(secretos.descifrar(c.sifen_certificado), secretos.descifrar(c.sifen_certificado_clave));
}

async function activar(clinicaId, activo, usuario) {
  const c = await cfgCompleta(clinicaId);
  if (activo) {
    const falta = faltantes(c);
    if (falta.length) throw new ApiError(400, `Para activar la factura electrónica falta: ${falta.join(', ')}.`);
  }
  await query(`UPDATE facturacion_config SET modo_emision=$2::varchar, sifen_activado_en=CASE WHEN $2::varchar='electronico' THEN now() ELSE sifen_activado_en END, actualizado_en=now(), actualizado_por=$3 WHERE clinica_id=$1`,
    [clinicaId, activo ? 'electronico' : 'timbrado', usuario.id]);
  await auditoria.registrar({ clinicaId, usuarioId: usuario.id, usuarioNombre: usuario.nombre, accion: activo ? 'activar_sifen' : 'desactivar_sifen', modulo: 'facturacion', entidadId: 'sifen', detalle: { ambiente: c.sifen_ambiente } });
  return estado(clinicaId);
}

async function probar(clinicaId) {
  const c = await cfgCompleta(clinicaId);
  const cert = await certDe(c);
  const ruc = rucPartes(c.ruc);
  if (!ruc) throw new ApiError(400, 'Cargá el RUC con dígito verificador');
  try {
    const r = await cliente.ruc(c.sifen_ambiente, dId(), ruc.numero, cert);
    return { ok: r.codigo === '0502', ...r };
  } catch (e) { throw new ApiError(502, e.message); }
}

// ------------------------------------------------------------- documento
function paramsEmisor(c) {
  const k = constantes();
  const desc = (lista, cod) => (lista.find((x) => x.codigo === cod) || {}).descripcion;
  return {
    version: 150,
    ruc: String(c.ruc).replace(/\s/g, ''),
    razonSocial: c.sifen_ambiente === 'prod' ? c.razon_social : TEXTO_PRUEBA,
    nombreFantasia: c.nombre_comercial || c.razon_social,
    actividadesEconomicas: [{ codigo: c.sifen_actividad_codigo, descripcion: c.actividad_economica }],
    timbradoNumero: c.timbrado,
    timbradoFecha: (c.timbrado_inicio instanceof Date ? c.timbrado_inicio.toISOString() : String(c.timbrado_inicio)).slice(0, 10),
    tipoContribuyente: c.sifen_tipo_contribuyente,
    ...(c.sifen_tipo_regimen ? { tipoRegimen: c.sifen_tipo_regimen } : {}),
    establecimientos: [{
      codigo: c.establecimiento, direccion: c.direccion, numeroCasa: c.sifen_numero_casa || '0',
      departamento: c.sifen_departamento, departamentoDescripcion: desc(k.departamentos, c.sifen_departamento),
      distrito: c.sifen_distrito, distritoDescripcion: desc(k.distritos, c.sifen_distrito),
      ciudad: c.sifen_ciudad, ciudadDescripcion: desc(k.ciudades, c.sifen_ciudad),
      telefono: c.telefono || undefined, email: c.email || undefined, denominacion: c.nombre_comercial || undefined,
    }],
  };
}

const PAGOS = { efectivo: 1, cheque: 2, tarjeta_credito: 3, tarjeta_debito: 4, tarjeta: 3, transferencia: 5, qr: 21, billetera: 7 };

function clienteDe(f) {
  const ruc = rucPartes(f.cliente_ruc);
  if (ruc) {
    return { contribuyente: true, ruc: `${ruc.numero}-${ruc.dv}`, razonSocial: f.cliente_nombre, tipoOperacion: 1, tipoContribuyente: ruc.numero.startsWith('80') ? 2 : 1, pais: 'PRY', paisDescripcion: 'Paraguay',
      ...(f.cliente_email ? { email: f.cliente_email } : {}) };
  }
  const ci = String(f.cliente_documento || '').replace(/\D/g, '');
  if (ci) return { contribuyente: false, tipoOperacion: 2, documentoTipo: 1, documentoNumero: ci, razonSocial: f.cliente_nombre, pais: 'PRY', paisDescripcion: 'Paraguay', ...(f.cliente_email ? { email: f.cliente_email } : {}) };
  return { contribuyente: false, tipoOperacion: 2, documentoTipo: 5, documentoNumero: '0', razonSocial: 'Sin Nombre', pais: 'PRY', paisDescripcion: 'Paraguay' };
}

function dataDe(f, items, { codigoSeguridad, fechaHora }) {
  const [est, pto, num] = String(f.numero_completo).split('-');
  const tipoPago = PAGOS[f.metodo_pago] || 1;
  const entrega = { tipo: tipoPago, monto: String(Math.round(Number(f.total))), moneda: 'PYG', cambio: 0 };
  if (tipoPago === 3 || tipoPago === 4) entrega.infoTarjeta = { tipo: 99, tipoDescripcion: 'Tarjeta', medioPago: 1 };
  return {
    tipoDocumento: 1, establecimiento: est, punto: pto, numero: num, codigoSeguridadAleatorio: codigoSeguridad,
    fecha: fechaHora, tipoEmision: 1, tipoTransaccion: 2, tipoImpuesto: 1, moneda: 'PYG',
    cliente: clienteDe(f),
    factura: { presencia: 1 },
    condicion: f.condicion === 'credito' ? { tipo: 2, credito: { tipo: 1, plazo: '30 días' } } : { tipo: 1, entregas: [entrega] },
    items: items.map((it) => {
      const tasa = Number(it.tasa_iva);
      const cantidad = Number(it.cantidad);
      return {
        codigo: it.tratamiento_id ? `T${it.tratamiento_id}` : `C${it.orden}`,
        descripcion: it.pieza ? `${it.descripcion} (pieza ${it.pieza})` : it.descripcion,
        unidadMedida: 77, cantidad, precioUnitario: Number(it.precio_unitario),
        descuento: Number(it.descuento) ? Math.round((Number(it.descuento) / cantidad) * 10000) / 10000 : 0,
        ivaTipo: tasa ? 1 : 3, ivaProporcion: tasa ? 100 : 0, iva: tasa,
      };
    }),
  };
}

// Valida antes de guardar una factura electrónica (mismos datos, número de muestra).
async function validarAntes(clinicaId, f, items) {
  const c = await cfgCompleta(clinicaId);
  try {
    await xmlgen().generateXMLDE(paramsEmisor(c), dataDe({ ...f, numero_completo: `${c.establecimiento}-${c.punto_expedicion}-0000001` }, items, { codigoSeguridad: '123456789', fechaHora: ahoraPy() }));
  } catch (e) { throw new ApiError(400, `El SIFEN no aceptaría esta factura: ${String(e && e.message ? e.message : e).replace(/^Error:\s*/, '').slice(0, 400)}`); }
}

async function firmarDoc(c, data) {
  let xml = await xmlgen().generateXMLDE(paramsEmisor(c), data);
  xml = xml.replace(/<dFecFirma>[^<]*<\/dFecFirma>/, `<dFecFirma>${ahoraPy()}</dFecFirma>`);
  const cert = await certDe(c);
  const firmado = firma.firmar(xml, cert, 'DE');
  const url = qr.enlace(firmado, { idCsc: c.sifen_id_csc, csc: secretos.descifrar(c.sifen_csc), ambiente: c.sifen_ambiente });
  const cdc = (firmado.match(/<DE Id="(\d{44})"/) || [])[1];
  return { xml: qr.agregar(firmado, url), cdc, qr: url, cert };
}
const opcionesDoc = (fecha) => ({ codigoSeguridad: String(crypto.randomInt(1, 999999999)).padStart(9, '0'), fechaHora: ahoraPy(String(fecha instanceof Date ? fecha.toISOString() : fecha).slice(0, 10)) });

async function generar(c, f, items) { return firmarDoc(c, dataDe(f, items, opcionesDoc(f.fecha))); }

// ---- Nota de crédito electrónica (tipo 5) ----
const MOTIVOS_NC = { 1: 'Devolución y ajuste de precios', 2: 'Devolución', 3: 'Descuento', 4: 'Bonificación', 8: 'Ajuste de precio' };

// Reparte el monto de la nota por tasa de IVA, en la misma proporción que la factura.
function itemsNota(f, itemsFactura, monto, motivo) {
  const porTasa = {};
  for (const it of itemsFactura) {
    const neto = Number(it.cantidad) * Number(it.precio_unitario) - Number(it.descuento || 0);
    porTasa[Number(it.tasa_iva)] = (porTasa[Number(it.tasa_iva)] || 0) + neto;
  }
  const tasas = Object.entries(porTasa).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const total = tasas.reduce((a, [, v]) => a + v, 0) || 1;
  let resto = Math.round(Number(monto));
  return tasas.map(([tasa, v], i) => {
    const m = i === tasas.length - 1 ? resto : Math.round(Number(monto) * v / total);
    resto -= m;
    const t = Number(tasa);
    return { codigo: `NC${t}`, descripcion: `${MOTIVOS_NC[motivo] || 'Crédito'} sobre la factura ${f.numero_completo}${tasas.length > 1 ? ` (IVA ${t ? `${t}%` : 'exento'})` : ''}`,
      unidadMedida: 77, cantidad: 1, precioUnitario: m, ivaTipo: t ? 1 : 3, ivaProporcion: t ? 100 : 0, iva: t };
  }).filter((x) => x.precioUnitario > 0);
}

function dataNota(f, nc, itemsFactura, { codigoSeguridad, fechaHora }) {
  const [est, pto, num] = String(nc.numero_completo).split('-');
  return {
    tipoDocumento: 5, establecimiento: est, punto: pto, numero: num, codigoSeguridadAleatorio: codigoSeguridad,
    fecha: fechaHora, tipoEmision: 1, tipoTransaccion: 2, tipoImpuesto: 1, moneda: 'PYG',
    cliente: clienteDe(f),
    notaCreditoDebito: { motivo: nc.motivo_sifen },
    documentoAsociado: { formato: 1, cdc: f.cdc },
    items: itemsNota(f, itemsFactura, nc.monto, nc.motivo_sifen),
  };
}

async function validarNotaAntes(clinicaId, f, itemsFactura, monto, motivo) {
  const c = await cfgCompleta(clinicaId);
  try {
    await xmlgen().generateXMLDE(paramsEmisor(c), dataNota(f, { numero_completo: `${c.establecimiento}-${c.punto_expedicion}-0000001`, monto, motivo_sifen: motivo }, itemsFactura, { codigoSeguridad: '123456789', fechaHora: ahoraPy() }));
  } catch (e) { throw new ApiError(400, `El SIFEN no aceptaría esta nota de crédito: ${String(e && e.message ? e.message : e).replace(/^Error:\s*/, '').slice(0, 400)}`); }
}

async function evento(facturaId, tipo, detalle) {
  await query("INSERT INTO factura_eventos (factura_id, tipo, detalle, usuario_id) VALUES ($1,$2,$3,NULL)", [facturaId, tipo, JSON.stringify(detalle)]).catch(() => {});
}

/* Núcleo común de factura y nota: consulta si ya había salido sin respuesta, genera, firma,
   guarda y manda. `tabla` es una lista fija ('facturas' | 'notas_credito'). */
async function procesar(tabla, fila, c, armarData) {
  if (!['facturas', 'notas_credito'].includes(tabla)) throw new Error('tabla no válida');
  const cert = await certDe(c);
  if (fila.cdc && fila.sifen_estado === 'enviado') {
    try {
      const q = await cliente.consulta(c.sifen_ambiente, dId(), fila.cdc, cert);
      if (q.encontrado) return guardarResultado(tabla, fila, { estado: 'Aprobado', mensajes: [{ codigo: q.codigo, mensaje: q.mensaje }] });
    } catch (e) { return guardarError(tabla, fila, e.message); }
  }
  let doc;
  try { doc = await firmarDoc(c, armarData(opcionesDoc(fila.fecha))); } catch (e) {
    const msg = String(e && e.message ? e.message : e).replace(/^Error:\s*/, '').slice(0, 500);
    await query(`UPDATE ${tabla} SET sifen_estado='rechazado', sifen_error=$2 WHERE id=$1`, [fila.id, `No se pudo armar el documento: ${msg}`]);
    return { estado: 'rechazado', error: msg };
  }
  await query(`UPDATE ${tabla} SET cdc=$2, sifen_xml=$3, sifen_qr=$4, sifen_estado='enviado', sifen_intentos=sifen_intentos+1, sifen_enviado_en=now() WHERE id=$1`, [fila.id, doc.cdc, doc.xml, doc.qr]);
  try {
    const r = await cliente.recibe(c.sifen_ambiente, dId(), doc.xml, doc.cert);
    return guardarResultado(tabla, { ...fila, cdc: doc.cdc }, r);
  } catch (e) {
    if (e.conexion) return guardarError(tabla, { ...fila, cdc: doc.cdc }, e.message);
    throw e;
  }
}

async function guardarError(tabla, fila, mensaje) {
  // Sin respuesta: queda 'enviado' si llegó a salir (se consulta después) o 'pendiente'.
  await query(`UPDATE ${tabla} SET sifen_error=$2, sifen_estado=CASE WHEN cdc IS NULL THEN 'pendiente' ELSE sifen_estado END WHERE id=$1`, [fila.id, mensaje]);
  return { estado: fila.cdc ? 'enviado' : 'pendiente', error: mensaje };
}

async function guardarResultado(tabla, fila, r) {
  const aprobado = /^Aprobado/i.test(String(r.estado || ''));
  const texto = (r.mensajes || []).map((m) => `${m.codigo ? `${m.codigo}: ` : ''}${m.mensaje || ''}`).join(' · ').slice(0, 1000);
  const estadoNuevo = aprobado ? 'aprobado' : (r.estado ? 'rechazado' : 'enviado');
  await query(`UPDATE ${tabla} SET sifen_estado=$2, sifen_respuesta=$3, sifen_error=$4 WHERE id=$1`,
    [fila.id, estadoNuevo, JSON.stringify({ estado: r.estado, protocolo: r.protocolo || null, fecha: r.fecha || null, mensajes: r.mensajes || [] }), aprobado ? (/observaci/i.test(r.estado) ? texto : null) : (texto || 'El SIFEN no confirmó el documento')]);
  return { estado: estadoNuevo, cdc: fila.cdc, mensaje: texto || null, mensajes: r.mensajes };
}

/** Genera, firma y envía la factura. Devuelve el estado final. Nunca lanza por falta de conexión. */
async function emitir(clinicaId, facturaId) {
  return conCandado(`sifen:factura:${facturaId}`, async () => {
    const f = (await query('SELECT * FROM facturas WHERE clinica_id=$1 AND id=$2', [clinicaId, facturaId])).rows[0];
    if (!f) throw new ApiError(404, 'Factura no encontrada');
    if (f.tipo !== 'factura_fiscal') throw new ApiError(400, 'Es un comprobante interno: no va al SIFEN');
    if (f.estado === 'anulada') throw new ApiError(409, 'La factura está anulada');
    if (f.sifen_estado === 'aprobado' || f.sifen_estado === 'cancelado') return { estado: f.sifen_estado, cdc: f.cdc };
    const c = await cfgCompleta(clinicaId);
    const items = (await query('SELECT * FROM factura_items WHERE factura_id=$1 ORDER BY orden, id', [f.id])).rows;
    const r = await procesar('facturas', f, c, (op) => dataDe(f, items, op));
    if (r.estado === 'aprobado' || r.estado === 'rechazado') {
      await evento(f.id, r.estado === 'aprobado' ? 'sifen_aprobado' : 'sifen_rechazado', { cdc: r.cdc, mensajes: r.mensajes || r.error });
    }
    if (r.estado === 'rechazado') {
      require('../../utils/alertas').alertarAdmins(clinicaId, { tipo: 'facturacion', clave: `sifen-rechazo-${f.id}`, titulo: `El SIFEN rechazó la factura ${f.numero_completo}`, mensaje: r.mensaje || r.error || 'Revisá los datos y reenviala.', ruta: `facturacion/factura/${f.id}` }).catch(() => {});
    }
    return r;
  });
}

/** Genera, firma y envía una nota de crédito electrónica. Si el SIFEN la rechaza, la nota se anula
    (no descuenta del saldo) y su número se inutiliza. */
async function emitirNota(clinicaId, ncId) {
  return conCandado(`sifen:nota:${ncId}`, async () => {
    const nc = (await query("SELECT * FROM notas_credito WHERE clinica_id=$1 AND id=$2 AND tipo='nota_credito_fiscal'", [clinicaId, ncId])).rows[0];
    if (!nc) throw new ApiError(404, 'Nota de crédito no encontrada');
    if (['aprobado', 'cancelado', 'rechazado'].includes(nc.sifen_estado)) return { estado: nc.sifen_estado, cdc: nc.cdc };
    const f = (await query('SELECT * FROM facturas WHERE id=$1', [nc.factura_id])).rows[0];
    const c = await cfgCompleta(clinicaId);
    const items = (await query('SELECT * FROM factura_items WHERE factura_id=$1 ORDER BY orden, id', [f.id])).rows;
    const r = await procesar('notas_credito', nc, c, (op) => dataNota(f, nc, items, op));
    if (r.estado === 'aprobado') await evento(f.id, 'sifen_nota_aprobada', { nota: nc.numero_completo, cdc: r.cdc });
    if (r.estado === 'rechazado') {
      await query("UPDATE notas_credito SET estado='anulada' WHERE id=$1", [nc.id]);
      await evento(f.id, 'sifen_nota_rechazada', { nota: nc.numero_completo, mensajes: r.mensajes || r.error });
      const inu = await inutilizar(c, nc.numero_completo, 5, 'Nota de crédito rechazada por el SIFEN');
      await query('UPDATE notas_credito SET sifen_evento=$2 WHERE id=$1', [nc.id, JSON.stringify(inu)]);
      await require('../facturacion/facturacion.service').recalcularEstadoSistema(f.id, 'nota de crédito rechazada por el SIFEN').catch(() => {});
      require('../../utils/alertas').alertarAdmins(clinicaId, { tipo: 'facturacion', clave: `sifen-nc-rechazo-${nc.id}`, titulo: `El SIFEN rechazó la nota de crédito ${nc.numero_completo}`, mensaje: r.mensaje || r.error || 'La nota quedó anulada; podés emitir otra.', ruta: `facturacion/factura/${f.id}` }).catch(() => {});
    }
    return r;
  });
}

/** Reintenta lo que quedó sin respuesta (dentro de las 72 h). Lo llaman el ciclo automático y el cron. */
async function reintentarPendientes() {
  const r = await query(`SELECT f.id, f.clinica_id FROM facturas f
    WHERE f.tipo='factura_fiscal' AND f.estado<>'anulada' AND f.sifen_estado IN ('pendiente','enviado') AND f.sifen_intentos < $1
      AND f.creado_en > now() - interval '72 hours' ORDER BY f.id LIMIT 50`, [MAX_INTENTOS]);
  const n = await query(`SELECT id, clinica_id FROM notas_credito WHERE tipo='nota_credito_fiscal' AND estado='emitida' AND sifen_estado IN ('pendiente','enviado')
      AND sifen_intentos < $1 AND creado_en > now() - interval '72 hours' ORDER BY id LIMIT 50`, [MAX_INTENTOS]);
  let aprobadas = 0; let fallidas = 0;
  const contar = (e) => { if (e.estado === 'aprobado') aprobadas++; else if (e.estado === 'rechazado') fallidas++; };
  for (const x of r.rows) { try { contar(await emitir(x.clinica_id, x.id)); } catch (_e) { fallidas++; } }
  for (const x of n.rows) { try { contar(await emitirNota(x.clinica_id, x.id)); } catch (_e) { fallidas++; } }
  return { revisadas: r.rowCount + n.rowCount, aprobadas, fallidas };
}

// ------------------------------------------------------------- eventos
async function firmarEvento(c, generarSobre) {
  const cert = await certDe(c);
  const sobre = await generarSobre();
  const conFecha = sobre.replace(/<dFecFirma>[^<]*<\/dFecFirma>/, `<dFecFirma>${ahoraPy()}</dFecFirma>`);
  return { xml: firma.firmar(conFecha, cert, 'rEve'), cert };
}

/** Lo llama facturacion.anular para una factura electrónica. Lanza ApiError si no se puede. */
async function alAnular(clinicaId, f, motivo) {
  if (f.tipo !== 'factura_fiscal') return null;
  const c = await cfgCompleta(clinicaId);
  const id = Number(dId());
  if (f.sifen_estado === 'aprobado') {
    const aprobada = (await query("SELECT creado_en FROM factura_eventos WHERE factura_id=$1 AND tipo='sifen_aprobado' ORDER BY id LIMIT 1", [f.id])).rows[0];
    const desde = aprobada ? new Date(aprobada.creado_en) : new Date(f.sifen_enviado_en || f.creado_en);
    if (Date.now() - desde.getTime() > HORAS_CANCELAR * 3600 * 1000) {
      throw new ApiError(409, `Pasaron más de ${HORAS_CANCELAR} horas desde que el SIFEN la aprobó: ya no se puede cancelar. Emití una nota de crédito electrónica (botón «Nota de crédito»).`);
    }
    const params = paramsEmisor(c);
    const { xml, cert } = await firmarEvento(c, () => xmlgen().generateXMLEventoCancelacion(id, params, { cdc: f.cdc, motivo: String(motivo).slice(0, 500) }));
    let r;
    try { r = await cliente.evento(c.sifen_ambiente, xml, cert); } catch (e) { throw new ApiError(502, `No se pudo cancelar en el SIFEN: ${e.message}. Probá de nuevo en unos minutos.`); }
    if (!/^Aprobado/i.test(String(r.estado || ''))) throw new ApiError(409, `El SIFEN no aceptó la cancelación: ${(r.mensajes || []).map((m) => m.mensaje).join(' · ') || 'sin detalle'}`);
    return { sifen_estado: 'cancelado', sifen_evento: { tipo: 'cancelacion', estado: r.estado, mensajes: r.mensajes, fecha: ahoraPy() } };
  }
  if (f.sifen_estado === 'enviado' && f.cdc) {
    // Puede haber quedado aprobada sin que nos enteráramos: se pregunta antes.
    const cert = await certDe(c);
    let q;
    try { q = await cliente.consulta(c.sifen_ambiente, dId(), f.cdc, cert); } catch (e) { throw new ApiError(502, `No se pudo consultar la factura en el SIFEN: ${e.message}. Probá de nuevo en unos minutos.`); }
    if (q.encontrado) {
      await query("UPDATE facturas SET sifen_estado='aprobado' WHERE id=$1", [f.id]);
      return alAnular(clinicaId, { ...f, sifen_estado: 'aprobado' }, motivo);
    }
  }
  // Nunca se aprobó: se libera el número con un evento de inutilización (si falla, se anula igual y queda anotado).
  const ev = await inutilizar(c, f.numero_completo, 1, motivo);
  return { sifen_estado: f.sifen_estado, sifen_evento: ev };
}

/** Evento de inutilización de un número (1 = factura, 5 = nota de crédito). Nunca lanza. */
async function inutilizar(c, numeroCompleto, tipoDocumento, motivo) {
  const [est, pto, num] = String(numeroCompleto).split('-');
  try {
    const params = paramsEmisor(c);
    const { xml, cert } = await firmarEvento(c, () => xmlgen().generateXMLEventoInutilizacion(Number(dId()), params, {
      timbrado: c.timbrado, establecimiento: est, punto: pto, desde: Number(num), hasta: Number(num), tipoDocumento, motivo: String(motivo).slice(0, 500),
    }));
    const r = await cliente.evento(c.sifen_ambiente, xml, cert);
    return { tipo: 'inutilizacion', estado: r.estado, mensajes: r.mensajes, fecha: ahoraPy() };
  } catch (e) {
    return { tipo: 'inutilizacion', estado: 'pendiente', error: String(e.message || e).slice(0, 300), fecha: ahoraPy() };
  }
}

async function consultar(clinicaId, facturaId) {
  const f = (await query('SELECT * FROM facturas WHERE clinica_id=$1 AND id=$2', [clinicaId, facturaId])).rows[0];
  if (!f) throw new ApiError(404, 'Factura no encontrada');
  if (!f.cdc) throw new ApiError(400, 'La factura todavía no tiene CDC');
  const c = await cfgCompleta(clinicaId);
  try {
    const q = await cliente.consulta(c.sifen_ambiente, dId(), f.cdc, await certDe(c));
    if (q.encontrado && f.sifen_estado !== 'aprobado' && f.sifen_estado !== 'cancelado') await query("UPDATE facturas SET sifen_estado='aprobado', sifen_error=NULL WHERE id=$1", [f.id]);
    return { encontrado: q.encontrado, codigo: q.codigo, mensaje: q.mensaje };
  } catch (e) { throw new ApiError(502, e.message); }
}

module.exports = { estado, geografia, guardar, subirCertificado, activar, probar, validarAntes, validarNotaAntes, emitir, emitirNota, reintentarPendientes, alAnular, consultar, faltantes, ahoraPy, MOTIVOS_NC, _internos: { paramsEmisor, dataDe, dataNota, itemsNota, generar, cfgCompleta, rucPartes } };
