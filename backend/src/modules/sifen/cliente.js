/* Conexión con los servicios web del SIFEN (SOAP 1.2 sobre TLS mutuo con el certificado
   de la clínica). Ambiente de pruebas: sifen-test.set.gov.py; producción: sifen.set.gov.py.
   SIFEN_URL_BASE permite apuntar a un SIFEN falso en las pruebas automáticas. */
const https = require('https');
const http = require('http');
const xml2js = require('xml2js');

const RUTAS = {
  recibe: '/de/ws/sync/recibe.wsdl',
  evento: '/de/ws/eventos/evento.wsdl',
  consulta: '/de/ws/consultas/consulta.wsdl',
  ruc: '/de/ws/consultas/consulta-ruc.wsdl',
};
const NS = 'http://ekuatia.set.gov.py/sifen/xsd';
const TIEMPO = 45000;

function base(ambiente) {
  if (process.env.SIFEN_URL_BASE) return process.env.SIFEN_URL_BASE.replace(/\/$/, '');
  return ambiente === 'prod' ? 'https://sifen.set.gov.py' : 'https://sifen-test.set.gov.py';
}

const sobre = (cuerpo) => `<?xml version="1.0" encoding="UTF-8"?><env:Envelope xmlns:env="http://www.w3.org/2003/05/soap-envelope"><env:Header/><env:Body>${cuerpo}</env:Body></env:Envelope>`;
const sinDeclaracion = (xml) => String(xml).replace(/^<\?xml[^>]*\?>\s*/, '');

async function leerXml(texto) {
  const o = await xml2js.parseStringPromise(texto, { explicitArray: false, tagNameProcessors: [xml2js.processors.stripPrefix], attrNameProcessors: [xml2js.processors.stripPrefix] });
  return (o && o.Envelope && o.Envelope.Body) || o;
}

function enviar(ambiente, ruta, xml, cert) {
  const url = new URL(base(ambiente) + RUTAS[ruta]);
  const esHttps = url.protocol === 'https:';
  const opciones = {
    method: 'POST', hostname: url.hostname, port: url.port || (esHttps ? 443 : 80), path: url.pathname,
    headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Content-Length': Buffer.byteLength(xml), 'User-Agent': 'DOVA' },
    timeout: TIEMPO,
  };
  if (esHttps) Object.assign(opciones, { cert: cert.certPem + (cert.cadenaPem || ''), key: cert.keyPem, minVersion: 'TLSv1.2' });
  return new Promise((resolve, reject) => {
    const r = (esHttps ? https : http).request(opciones, (res) => {
      let datos = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { datos += c; if (datos.length > 5e6) r.destroy(new Error('Respuesta demasiado grande')); });
      res.on('end', async () => {
        if (!datos.trim().startsWith('<')) return reject(Object.assign(new Error(`El SIFEN respondió algo inesperado (HTTP ${res.statusCode})`), { conexion: true }));
        if (/^<html/i.test(datos.trim())) return reject(Object.assign(new Error('El SIFEN no está disponible en este momento'), { conexion: true }));
        try { resolve({ http: res.statusCode, cuerpo: await leerXml(datos), crudo: datos }); } catch (_e) { reject(Object.assign(new Error('No se pudo leer la respuesta del SIFEN'), { conexion: true })); }
      });
    });
    r.on('timeout', () => r.destroy(Object.assign(new Error('El SIFEN tardó demasiado en responder'), { conexion: true })));
    r.on('error', (e) => reject(Object.assign(new Error(e.conexion ? e.message : `No se pudo conectar con el SIFEN (${e.code || e.message})`), { conexion: true })));
    r.write(xml); r.end();
  });
}

const lista = (v) => (Array.isArray(v) ? v : v ? [v] : []);
const mensajes = (g) => lista(g).map((x) => ({ codigo: x.dCodRes, mensaje: x.dMsgRes }));

/** Envía un DE firmado (recepción sincrónica). */
async function recibe(ambiente, id, xmlFirmado, cert) {
  const r = await enviar(ambiente, 'recibe', sobre(`<rEnviDe xmlns="${NS}"><dId>${id}</dId><xDE>${sinDeclaracion(xmlFirmado)}</xDE></rEnviDe>`), cert);
  const ret = r.cuerpo.rRetEnviDe || {};
  const prot = ret.rProtDe || {};
  return { estado: prot.dEstRes || null, protocolo: prot.dProtAut || null, fecha: prot.dFecProc || null, mensajes: mensajes(prot.gResProc), crudo: r.crudo };
}

/** Envía un evento ya firmado (cancelación, inutilización). `xmlSobre` es el sobre SOAP completo. */
async function evento(ambiente, xmlSobre, cert) {
  const r = await enviar(ambiente, 'evento', xmlSobre, cert);
  const ret = r.cuerpo.rRetEnviEventoDe || {};
  const g = lista(ret.gResProcEVe)[0] || {};
  return { estado: g.dEstRes || null, mensajes: mensajes(g.gResProc), crudo: r.crudo };
}

/** Consulta un DE por CDC. */
async function consulta(ambiente, id, cdc, cert) {
  const r = await enviar(ambiente, 'consulta', sobre(`<rEnviConsDeRequest xmlns="${NS}"><dId>${id}</dId><dCDC>${cdc}</dCDC></rEnviConsDeRequest>`), cert);
  const c = r.cuerpo.rEnviConsDeResponse || {};
  const conten = c.xContenDE ? String(typeof c.xContenDE === 'string' ? c.xContenDE : JSON.stringify(c.xContenDE)) : '';
  const estado = (conten.match(/<dEstRes>([^<]+)<\/dEstRes>/) || [])[1] || (/Aprobado/.test(conten) ? 'Aprobado' : null);
  return { codigo: c.dCodRes || null, mensaje: c.dMsgRes || null, encontrado: c.dCodRes === '0422', estado, crudo: r.crudo };
}

/** Consulta un RUC (sirve para probar la conexión y el certificado). */
async function ruc(ambiente, id, numero, cert) {
  const r = await enviar(ambiente, 'ruc', sobre(`<rEnviConsRUC xmlns="${NS}"><dId>${id}</dId><dRUCCons>${numero}</dRUCCons></rEnviConsRUC>`), cert);
  const c = r.cuerpo.rResEnviConsRUC || {};
  const d = c.xContRUC || {};
  return { codigo: c.dCodRes || null, mensaje: c.dMsgRes || null, razonSocial: d.dRazCons || null, estado: d.dDesEstCons || null, facturadorElectronico: d.dRUCFactElec || null };
}

module.exports = { recibe, evento, consulta, ruc, base, RUTAS };
