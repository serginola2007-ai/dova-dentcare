// Factura electrónica (SIFEN) contra un SIFEN falso local (:4710).
// El servidor de prueba tiene que arrancar con SIFEN_URL_BASE=http://localhost:4710.
// Cubre: certificado, configuración (sin devolver secretos), activar, emisión firmada con QR y CDC,
// aprobación, rechazo y reenvío, corte de conexión y reintento, KuDE, cancelación, inutilización,
// plazo de 48 h, bloqueos (nota de crédito, edición) y volver a comprobantes internos.
// Requiere DATABASE_URL (dova_sim) y DOVA_URL. Usa la clínica 1 (admin/admin).
process.env.SIFEN_URL_BASE = 'http://localhost:4710';
const http = require('http');
const crypto = require('crypto');
const forge = require('node-forge');
const { SignedXml } = require('xml-crypto');
const { Pool } = require('pg');
const db = new Pool({ connectionString: process.env.DATABASE_URL });
const B = (process.env.DOVA_URL || 'http://localhost:4500') + '/api'; const res = [];
const P = (n, ok, d) => { res.push(!!ok); console.log(ok ? 'OK  ' : 'MAL ', n, ok ? '' : String(JSON.stringify(d)).slice(0, 500)); };
const req = async (m, url, body, tok) => {
  const r = await fetch(B + url, { method: m, headers: { 'content-type': 'application/json', ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { s: r.status, j: await r.json().catch(() => null), h: r.headers };
};

// ---- Certificado de prueba (autofirmado) ----
function crearP12(clave) {
  const keys = forge.pki.rsa.generateKeyPair(2048);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey; cert.serialNumber = '01';
  cert.validity.notBefore = new Date(Date.now() - 86400000); cert.validity.notAfter = new Date(Date.now() + 365 * 86400000);
  const attrs = [{ name: 'commonName', value: 'CLINICA PRUEBA SIFEN' }, { type: '2.5.4.5', value: 'RUC80012345-6' }, { name: 'countryName', value: 'PY' }];
  cert.setSubject(attrs); cert.setIssuer(attrs); cert.sign(keys.privateKey, forge.md.sha256.create());
  const p12 = forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], clave, { algorithm: '3des' });
  return Buffer.from(forge.asn1.toDer(p12).getBytes(), 'binary');
}

// ---- SIFEN falso ----
const aprobados = new Set(); const recibidos = []; let cortarProximo = false; let rechazarProximo = false; let eventos = [];
const respuesta = (cuerpo) => `<?xml version="1.0" encoding="UTF-8"?><env:Envelope xmlns:env="http://www.w3.org/2003/05/soap-envelope"><env:Header/><env:Body>${cuerpo}</env:Body></env:Envelope>`;
function verificarFirma(xml, tag) {
  const cert = (xml.match(/<X509Certificate>([^<]+)<\/X509Certificate>/) || [])[1];
  const sigXml = (xml.match(/<Signature[\s\S]*?<\/Signature>/) || [])[0];
  if (!cert || !sigXml) return false;
  const sig = new SignedXml({ publicCert: `-----BEGIN CERTIFICATE-----\n${cert}\n-----END CERTIFICATE-----` });
  sig.loadSignature(sigXml);
  try { return sig.checkSignature(xml) && sig.getSignedReferences().some((r) => r.includes(`<${tag}`)); } catch (_e) { return false; }
}
const sifen = http.createServer((rq, rs) => {
  let datos = ''; rq.on('data', (c) => { datos += c; });
  rq.on('end', () => {
    if (cortarProximo && rq.url.includes('recibe')) { cortarProximo = false; rq.socket.destroy(); return; }
    rs.setHeader('content-type', 'application/xml');
    if (rq.url.includes('/sync/recibe')) {
      const de = (datos.match(/<xDE>([\s\S]*)<\/xDE>/) || [])[1] || '';
      const cdc = (de.match(/<DE Id="(\d{44})"/) || [])[1];
      const firmaOk = verificarFirma(de, 'DE');
      recibidos.push({ cdc, firmaOk, de });
      const rechazar = !firmaOk || rechazarProximo || /RECHAZAR/.test(de); rechazarProximo = false;
      if (!rechazar) aprobados.add(cdc);
      return rs.end(respuesta(`<ns2:rRetEnviDe xmlns:ns2="http://ekuatia.set.gov.py/sifen/xsd"><ns2:rProtDe><ns2:Id>${cdc}</ns2:Id><ns2:dFecProc>2026-12-24T10:00:00</ns2:dFecProc><ns2:dEstRes>${rechazar ? 'Rechazado' : 'Aprobado'}</ns2:dEstRes>${rechazar ? '' : '<ns2:dProtAut>123456789</ns2:dProtAut>'}<ns2:gResProc><ns2:dCodRes>${rechazar ? '1305' : '0260'}</ns2:dCodRes><ns2:dMsgRes>${rechazar ? (firmaOk ? 'RUC del receptor inexistente' : 'Firma inválida') : 'Autorización del DE satisfactoria'}</ns2:dMsgRes></ns2:gResProc></ns2:rProtDe></ns2:rRetEnviDe>`));
    }
    if (rq.url.includes('/eventos/evento')) {
      const firmaOk = verificarFirma(datos, 'rEve');
      const tipo = /rGeVeCan/.test(datos) ? 'cancelacion' : /rGeVeInu/.test(datos) ? 'inutilizacion' : 'otro';
      eventos.push({ tipo, firmaOk });
      return rs.end(respuesta(`<ns2:rRetEnviEventoDe xmlns:ns2="http://ekuatia.set.gov.py/sifen/xsd"><ns2:dFecProc>2026-12-24T10:00:00</ns2:dFecProc><ns2:gResProcEVe><ns2:dEstRes>${firmaOk ? 'Aprobado' : 'Rechazado'}</ns2:dEstRes><ns2:id>1</ns2:id><ns2:gResProc><ns2:dCodRes>${firmaOk ? '0600' : '4000'}</ns2:dCodRes><ns2:dMsgRes>${firmaOk ? 'Evento registrado correctamente' : 'Firma inválida'}</ns2:dMsgRes></ns2:gResProc></ns2:gResProcEVe></ns2:rRetEnviEventoDe>`));
    }
    if (rq.url.includes('/consultas/consulta-ruc')) return rs.end(respuesta('<ns2:rResEnviConsRUC xmlns:ns2="http://ekuatia.set.gov.py/sifen/xsd"><ns2:dCodRes>0502</ns2:dCodRes><ns2:dMsgRes>RUC encontrado</ns2:dMsgRes><ns2:xContRUC><ns2:dRUCCons>80012345</ns2:dRUCCons><ns2:dRazCons>CLINICA PRUEBA</ns2:dRazCons><ns2:dCodEstCons>ACT</ns2:dCodEstCons><ns2:dDesEstCons>ACTIVO</ns2:dDesEstCons><ns2:dRUCFactElec>S</ns2:dRUCFactElec></ns2:xContRUC></ns2:rResEnviConsRUC>'));
    if (rq.url.includes('/consultas/consulta')) {
      const cdc = (datos.match(/<dCDC>(\d{44})<\/dCDC>/) || [])[1];
      const ok = aprobados.has(cdc);
      return rs.end(respuesta(`<ns2:rEnviConsDeResponse xmlns:ns2="http://ekuatia.set.gov.py/sifen/xsd"><ns2:dFecProc>2026-12-24T10:00:00</ns2:dFecProc><ns2:dCodRes>${ok ? '0422' : '0420'}</ns2:dCodRes><ns2:dMsgRes>${ok ? 'CDC encontrado' : 'Documento No Existe en SIFEN o ha sido Rechazado'}</ns2:dMsgRes></ns2:rEnviConsDeResponse>`));
    }
    rs.statusCode = 404; rs.end('<html>no</html>');
  });
});

(async () => {
  await new Promise((r) => sifen.listen(4710, r));
  let cfgAntes = null;
  try {
    await db.query("DELETE FROM login_intentos; UPDATE usuarios SET debe_cambiar_clave=false WHERE username='admin' AND clinica_id=1");
    const A = (await req('POST', '/auth/login', { username: 'admin', password: 'admin' })).j.accessToken;
    cfgAntes = (await db.query('SELECT * FROM facturacion_config WHERE clinica_id=1')).rows[0];
    const suf = Date.now() % 1000000;

    // Certificado (unitario)
    const p12 = crearP12('clave123');
    const certificado = require('../src/modules/sifen/certificado');
    const c = certificado.leer(p12.toString('base64'), 'clave123');
    P('lee el certificado: titular, RUC y vencimiento', c.titular === 'CLINICA PRUEBA SIFEN' && /^80012345/.test(c.ruc) && c.vence > '2026-12-01', c);
    let malaClave = null; try { certificado.leer(p12.toString('base64'), 'otra'); } catch (e) { malaClave = e; }
    P('contraseña equivocada da un error claro', malaClave && malaClave.status === 400 && /contraseña/.test(malaClave.message), malaClave && malaClave.message);

    // Configuración
    await req('PUT', '/facturacion/config', { ruc: '80012345-6', razonSocial: 'Clínica Prueba S.A.', timbrado: '12345678', timbradoVence: '2030-12-31', direccion: 'Av. España', email: 'clinica@prueba.com', telefono: '021 555 555' }, A);
    const g = await req('GET', '/facturacion/sifen/geografia', undefined, A);
    P('ofrece departamentos, distritos y ciudades', g.s === 200 && g.j.departamentos.length === 18 && g.j.ciudades.length > 1000);
    P('dirección incoherente da 400', (await req('PUT', '/facturacion/sifen', { departamento: 1, distrito: 2, ciudad: 3 }, A)).s === 400);
    const sv = await req('PUT', '/facturacion/sifen', { ambiente: 'test', tipoContribuyente: 2, tipoRegimen: 8, actividadCodigo: '86202', actividadDescripcion: 'Actividades de odontología', numeroCasa: '123', departamento: 1, distrito: 1, ciudad: 1, timbradoInicio: '2026-01-01', idCsc: '1', csc: 'ABCD0000000000000000000000000000' }, A);
    P('sin certificado todavía no está lista', sv.s === 200 && !sv.j.listo && sv.j.faltantes.some((f) => /Certificado/.test(f)), sv.j);
    P('no se puede activar incompleta', (await req('POST', '/facturacion/sifen/activar', { activo: true }, A)).s === 400);
    const fd = new FormData(); fd.append('clave', 'clave123'); fd.append('certificado', new Blob([p12]), 'clinica.p12');
    const sc = await fetch(`${B}/facturacion/sifen/certificado`, { method: 'POST', headers: { authorization: `Bearer ${A}` }, body: fd }).then((r) => r.json());
    P('carga el certificado y queda lista', sc.listo === true && sc.certificado && sc.certificado.titular === 'CLINICA PRUEBA SIFEN', sc);
    const est = await req('GET', '/facturacion/sifen', undefined, A);
    const plano = JSON.stringify(est.j);
    P('nunca devuelve el CSC ni el certificado', !plano.includes('ABCD0000000000000000000000000000') && !plano.includes('BEGIN') && /•/.test(est.j.csc), est.j.csc);
    const enBase = (await db.query('SELECT sifen_csc, sifen_certificado FROM facturacion_config WHERE clinica_id=1')).rows[0];
    P('el CSC y el certificado quedan cifrados en la base', !enBase.sifen_csc.includes('ABCD') && !enBase.sifen_certificado.startsWith('MII'));
    const pr = await req('POST', '/facturacion/sifen/probar', undefined, A);
    P('probar conexión consulta el RUC propio', pr.s === 200 && pr.j.ok && pr.j.razonSocial === 'CLINICA PRUEBA', pr.j);
    const act = await req('POST', '/facturacion/sifen/activar', { activo: true }, A);
    P('se activa la factura electrónica', act.s === 200 && act.j.activo);
    const cfg = (await req('GET', '/facturacion/config', undefined, A)).j;
    P('la configuración pasa a modo electrónico', cfg.modo === 'electronico');

    // Emitir y aprobar
    const pac = (await req('POST', '/pacientes', { nombre: 'Lucía', apellido: `Sifen ${suf}`, ci: String(4500000 + suf), telefono: '0981 111 222' }, A)).j;
    const nueva = (extra = {}) => req('POST', '/facturacion', { pacienteId: pac.id, condicion: 'contado', metodoPago: 'efectivo', items: [{ descripcion: 'Limpieza dental', cantidad: 1, precioUnitario: 150000, tasaIva: 10 }, { descripcion: 'Radiografía', cantidad: 2, precioUnitario: 40000, descuento: 10000, tasaIva: 10 }], ...extra }, A);
    const f1 = await nueva();
    const db1 = (await db.query('SELECT * FROM facturas WHERE id=$1', [f1.j && f1.j.id])).rows[0] || {};
    P('emite factura electrónica aprobada con CDC de 44 dígitos', f1.s === 201 && db1.tipo === 'factura_fiscal' && db1.es_fiscal && db1.sifen_estado === 'aprobado' && /^\d{44}$/.test(db1.cdc || ''), { s: f1.s, e: f1.j && f1.j.error, est: db1.sifen_estado, err: db1.sifen_error });
    const rec = recibidos[recibidos.length - 1] || {};
    P('el SIFEN recibió el XML con firma válida', rec.firmaOk === true && rec.cdc === db1.cdc);
    P('el XML lleva timbrado, RUC, receptor y totales', /<dNumTim>12345678<\/dNumTim>/.test(rec.de) && /<dRucEm>80012345<\/dRucEm>/.test(rec.de) && /<dNumIDRec>\d+<\/dNumIDRec>/.test(rec.de) && /<dTotGralOpe>220000<\/dTotGralOpe>/.test(rec.de), (rec.de || '').slice(0, 300));
    P('en ambiente de pruebas usa el nombre de emisor exigido', /sin valor comercial ni fiscal/.test(rec.de));
    const qrUrl = db1.sifen_qr || '';
    const [, params, hash] = qrUrl.match(/consultas-test\/qr\?(.*)&cHashQR=([0-9a-f]{64})$/) || [];
    P('QR con el hash del CSC correcto', !!params && crypto.createHash('sha256').update(params + 'ABCD0000000000000000000000000000').digest('hex') === hash && params.includes(`Id=${db1.cdc}`), qrUrl.slice(0, 200));
    P('el XML guardado incluye el QR (gCamFuFD)', /<gCamFuFD><dCarQR>https:\/\/ekuatia/.test(db1.sifen_xml || ''));
    const fecha = (db1.sifen_xml.match(/<dFecFirma>([^<]+)<\/dFecFirma>/) || [])[1] || '';
    P('fecha de firma en hora de Paraguay (no en el futuro)', fecha && new Date(`${fecha}-03:00`).getTime() <= Date.now() + 60000, fecha);
    const pdf = await fetch(`${B}/facturacion/${db1.id}/pdf`, { headers: { authorization: `Bearer ${A}` } });
    P('el KuDE en PDF se genera', pdf.status === 200 && pdf.headers.get('content-type') === 'application/pdf' && (await pdf.arrayBuffer()).byteLength > 5000);
    const tk = await fetch(`${B}/facturacion/${db1.id}/pdf?formato=ticket`, { headers: { authorization: `Bearer ${A}` } });
    P('el KuDE en ticket se genera', tk.status === 200);
    P('no se puede cambiar el cliente de una aprobada', (await req('PUT', `/facturacion/${db1.id}`, { clienteNombre: 'Otro' }, A)).s === 409);
    const cons = await req('POST', `/facturacion/${db1.id}/sifen/consultar`, undefined, A);
    P('consultar por CDC la encuentra', cons.s === 200 && cons.j.encontrado);

    // Rechazo y reenvío
    const f2 = await nueva({ clienteNombre: 'RECHAZAR Pérez' });
    const db2 = (await db.query('SELECT * FROM facturas WHERE id=$1', [f2.j.id])).rows[0];
    P('un rechazo queda con el motivo', db2.sifen_estado === 'rechazado' && /inexistente/.test(db2.sifen_error || ''), { e: db2.sifen_estado, m: db2.sifen_error });
    const cdcViejo = db2.cdc;
    P('a una rechazada se le puede corregir el cliente', (await req('PUT', `/facturacion/${db2.id}`, { clienteNombre: 'Lucía Corregida' }, A)).s === 200);
    const re = await req('POST', `/facturacion/${db2.id}/sifen/reenviar`, undefined, A);
    const db2b = (await db.query('SELECT sifen_estado, cdc FROM facturas WHERE id=$1', [db2.id])).rows[0];
    P('reenviar después de corregir la aprueba (CDC nuevo)', re.s === 200 && db2b.sifen_estado === 'aprobado' && db2b.cdc !== cdcViejo, { s: re.s, j: re.j && (re.j.error || re.j.estado), db2b });

    // Corte de conexión y reintento automático
    cortarProximo = true;
    const f3 = await nueva();
    const db3 = (await db.query('SELECT sifen_estado, sifen_error, cdc FROM facturas WHERE id=$1', [f3.j.id])).rows[0];
    P('sin conexión la factura se guarda igual y queda esperando', f3.s === 201 && db3.sifen_estado === 'enviado' && /conectar|SIFEN/.test(db3.sifen_error || ''), db3);
    const rt = await require('../src/modules/sifen/sifen.service').reintentarPendientes();
    const db3b = (await db.query('SELECT sifen_estado FROM facturas WHERE id=$1', [f3.j.id])).rows[0];
    P('el reintento automático la aprueba', rt.aprobadas >= 1 && db3b.sifen_estado === 'aprobado', { rt, db3b });

    // Cancelación (aprobada) e inutilización (nunca aprobada)
    eventos = [];
    const an = await req('POST', `/facturacion/${db1.id}/anular`, { motivo: 'Error en los datos del cliente' }, A);
    const db1b = (await db.query('SELECT estado, sifen_estado, sifen_evento FROM facturas WHERE id=$1', [db1.id])).rows[0];
    P('anular una aprobada la cancela en el SIFEN (evento firmado)', an.s === 200 && db1b.estado === 'anulada' && db1b.sifen_estado === 'cancelado' && eventos[0] && eventos[0].tipo === 'cancelacion' && eventos[0].firmaOk, { s: an.s, db1b, eventos });
    const f4 = await nueva({ clienteNombre: 'RECHAZAR de nuevo' });
    eventos = [];
    const an4 = await req('POST', `/facturacion/${f4.j.id}/anular`, { motivo: 'No se va a reenviar' }, A);
    const db4 = (await db.query('SELECT estado, sifen_evento FROM facturas WHERE id=$1', [f4.j.id])).rows[0];
    P('anular una rechazada inutiliza su número', an4.s === 200 && db4.estado === 'anulada' && db4.sifen_evento.tipo === 'inutilizacion' && eventos[0] && eventos[0].tipo === 'inutilizacion' && eventos[0].firmaOk, { db4, eventos });
    const f5 = await nueva();
    await db.query("UPDATE factura_eventos SET creado_en = now() - interval '50 hours' WHERE factura_id=$1 AND tipo='sifen_aprobado'", [f5.j.id]);
    const an5 = await req('POST', `/facturacion/${f5.j.id}/anular`, { motivo: 'Pasado el plazo' }, A);
    P('pasadas 48 h ya no se cancela', an5.s === 409 && /48 horas/.test(an5.j.error.message), an5.j);

    // Consumidor final sin documento → innominado
    const sinCi = (await db.query("INSERT INTO pacientes (clinica_id, nombre, apellido, activo) VALUES (1,'Sin','Documento',true) RETURNING id")).rows[0].id;
    const f6 = await nueva({ pacienteId: sinCi, clienteNombre: 'Consumidor final' });
    const x6 = recibidos[recibidos.length - 1].de;
    P('sin documento va como innominado', f6.s === 201 && /<iTipIDRec>5<\/iTipIDRec>/.test(x6) && /<dNomRec>Sin Nombre<\/dNomRec>/.test(x6), x6.match(/<gDatRec>.*<\/gDatRec>/));
    // Cliente con RUC
    const f7 = await nueva({ clienteRuc: '80054321-0', clienteNombre: 'Empresa Cliente S.A.' });
    const x7 = recibidos[recibidos.length - 1].de;
    P('con RUC va como contribuyente', f7.s === 201 && /<iNatRec>1<\/iNatRec>/.test(x7) && /<dRucRec>80054321<\/dRucRec>/.test(x7));
    // Tarjeta y crédito
    const f8 = await nueva({ metodoPago: 'tarjeta_credito' });
    P('cobro con tarjeta pasa la validación', f8.s === 201 && (await db.query('SELECT sifen_estado FROM facturas WHERE id=$1', [f8.j.id])).rows[0].sifen_estado === 'aprobado', f8.j && f8.j.error);
    const f9 = await req('POST', '/facturacion', { pacienteId: pac.id, condicion: 'credito', items: [{ descripcion: 'Corona', cantidad: 1, precioUnitario: 900000, tasaIva: 10 }] }, A);
    P('factura a crédito se aprueba', f9.s === 201 && /<iCondOpe>2<\/iCondOpe>/.test(recibidos[recibidos.length - 1].de), f9.j && f9.j.error);

    // Nota de crédito electrónica
    const notaDb = async (fid) => (await db.query('SELECT * FROM notas_credito WHERE factura_id=$1 ORDER BY id DESC LIMIT 1', [fid])).rows[0];
    const mixta = await nueva({ items: [{ descripcion: 'Gravado', cantidad: 1, precioUnitario: 100000, tasaIva: 10 }, { descripcion: 'Exento', cantidad: 1, precioUnitario: 50000, tasaIva: 0 }] });
    const nc = await req('POST', `/facturacion/${mixta.j.id}/notas-credito`, { monto: 30000, motivo: 'Descuento acordado', motivoSifen: 3 }, A);
    const n1 = await notaDb(mixta.j.id); const xn = recibidos[recibidos.length - 1];
    P('nota de crédito electrónica aprobada, firmada y con CDC propio', nc.s < 300 && n1.tipo === 'nota_credito_fiscal' && n1.sifen_estado === 'aprobado' && xn.firmaOk && n1.cdc === xn.cdc, { s: nc.s, e: nc.j && nc.j.error, est: n1 && n1.sifen_estado, err: n1 && n1.sifen_error });
    const cdcMixta = (await db.query('SELECT cdc FROM facturas WHERE id=$1', [mixta.j.id])).rows[0].cdc;
    P('la nota va como tipo 5 y asociada a la factura', /<iTiDE>5<\/iTiDE>/.test(xn.de) && xn.de.includes(`<dCdCDERef>${cdcMixta}</dCdCDERef>`) && /<iMotEmi>3<\/iMotEmi>/.test(xn.de));
    P('reparte el monto por IVA como la factura (20.000 y 10.000)', /<dPUniProSer>20000<\/dPUniProSer>/.test(xn.de) && /<dPUniProSer>10000<\/dPUniProSer>/.test(xn.de) && /<dTotGralOpe>30000<\/dTotGralOpe>/.test(xn.de));
    const npdf = await fetch(`${B}/facturacion/${mixta.j.id}/notas-credito/${n1.id}/pdf`, { headers: { authorization: `Bearer ${A}` } });
    P('KuDE de la nota en PDF', npdf.status === 200 && npdf.headers.get('content-type') === 'application/pdf');
    P('la nota no puede superar lo que queda de la factura', (await req('POST', `/facturacion/${mixta.j.id}/notas-credito`, { monto: 130000, motivo: 'Demasiado grande' }, A)).s === 400);
    P('con nota de crédito vigente la factura no se anula', (await req('POST', `/facturacion/${mixta.j.id}/anular`, { motivo: 'No debería poder' }, A)).s === 409);
    P('pasadas las 48 h sí se puede hacer la nota', (await req('POST', `/facturacion/${f5.j.id}/notas-credito`, { monto: 220000, motivo: 'Devolución total', motivoSifen: 2 }, A)).s < 300 && (await notaDb(f5.j.id)).sifen_estado === 'aprobado');
    cortarProximo = true;
    const paraCorte = await db.query("SELECT id FROM facturas WHERE id=$1", [f8.j.id]);
    await req('POST', `/facturacion/${paraCorte.rows[0].id}/notas-credito`, { monto: 1000, motivo: 'Corte de conexión' }, A);
    const nCorte = await notaDb(f8.j.id);
    await require('../src/modules/sifen/sifen.service').reintentarPendientes();
    P('sin conexión la nota espera y el reintento la aprueba', nCorte.sifen_estado === 'enviado' && (await notaDb(f8.j.id)).sifen_estado === 'aprobado', nCorte.sifen_estado);
    eventos = []; rechazarProximo = true;
    const nr = await req('POST', `/facturacion/${f9.j.id}/notas-credito`, { monto: 900000, motivo: 'La va a rechazar' }, A);
    const n9 = await notaDb(f9.j.id); const e9 = (await db.query('SELECT estado FROM facturas WHERE id=$1', [f9.j.id])).rows[0].estado;
    P('una nota rechazada se anula, inutiliza su número y no descuenta el saldo', nr.j.notaSifen.estado === 'rechazado' && n9.estado === 'anulada' && n9.sifen_evento.estado === 'Aprobado' && eventos[0].tipo === 'inutilizacion' && e9 === 'pendiente', { n: n9.estado, ev: n9.sifen_evento, e9 });

    // Volver a comprobantes internos
    await req('POST', '/facturacion/sifen/activar', { activo: false }, A);
    const f10 = await nueva();
    P('desactivada, vuelve a emitir comprobantes internos', f10.s === 201 && (await db.query('SELECT tipo, sifen_estado FROM facturas WHERE id=$1', [f10.j.id])).rows[0].tipo === 'comprobante_interno');
  } catch (e) { console.error(e); res.push(false); }
  // Deja la clínica 1 como estaba (sin factura electrónica).
  if (cfgAntes) await db.query("UPDATE facturacion_config SET modo_emision='timbrado', sifen_certificado=NULL, sifen_certificado_clave=NULL, sifen_csc=NULL, ruc=$2, razon_social=$3, timbrado=$4 WHERE clinica_id=$1", [1, cfgAntes.ruc, cfgAntes.razon_social, cfgAntes.timbrado]);
  sifen.close();
  const ok = res.filter(Boolean).length;
  console.log(`\n${ok}/${res.length} OK`);
  await db.end();
  process.exit(ok === res.length ? 0 : 1);
})();
