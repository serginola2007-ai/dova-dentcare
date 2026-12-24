/* Código QR del DE (Manual Técnico v150, gCamFuFD/dCarQR): enlace a la consulta pública de
   e-Kuatia con los datos del documento y cHashQR = SHA-256(parámetros + CSC). */
const crypto = require('crypto');

const valor = (xml, tag) => { const m = xml.match(new RegExp(`<${tag}>([^<]*)</${tag}>`)); return m ? m[1] : null; };
const hex = (s) => Buffer.from(String(s), 'utf8').toString('hex');

function enlace(xmlFirmado, { idCsc, csc, ambiente }) {
  const id = (xmlFirmado.match(/<DE Id="(\d{44})"/) || [])[1];
  if (!id) throw new Error('El XML no tiene CDC');
  const digest = valor(xmlFirmado, 'DigestValue');
  if (!digest) throw new Error('El XML tiene que estar firmado');
  const rec = valor(xmlFirmado, 'iNatRec') === '1' ? `dRucRec=${valor(xmlFirmado, 'dRucRec')}` : `dNumIDRec=${valor(xmlFirmado, 'dNumIDRec')}`;
  const items = (xmlFirmado.match(/<gCamItem>/g) || []).length;
  const params = `nVersion=${valor(xmlFirmado, 'dVerFor')}&Id=${id}&dFeEmiDE=${hex(valor(xmlFirmado, 'dFeEmiDE'))}&${rec}`
    + `&dTotGralOpe=${valor(xmlFirmado, 'dTotGralOpe') || 0}&dTotIVA=${valor(xmlFirmado, 'dTotIVA') || 0}&cItems=${items}`
    + `&DigestValue=${hex(digest)}&IdCSC=${idCsc}`;
  const hash = crypto.createHash('sha256').update(params + csc).digest('hex');
  const base = ambiente === 'prod' ? 'https://ekuatia.set.gov.py/consultas/qr?' : 'https://ekuatia.set.gov.py/consultas-test/qr?';
  return `${base}${params}&cHashQR=${hash}`;
}

// Agrega gCamFuFD (fuera de la firma) al final de rDE.
function agregar(xmlFirmado, url) {
  const esc = url.replace(/&/g, '&amp;');
  return xmlFirmado.replace(/<\/rDE>\s*$/, `<gCamFuFD><dCarQR>${esc}</dCarQR></gCamFuFD></rDE>`);
}

module.exports = { enlace, agregar };
