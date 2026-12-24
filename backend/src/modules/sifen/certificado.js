/* Certificado digital del emisor (.p12 / .pfx emitido por un prestador de servicios de
   certificación habilitado). Se usa para firmar cada documento y para la conexión segura
   (TLS mutuo) con los servicios de la DNIT. */
const forge = require('node-forge');
const { ApiError } = require('../../middlewares/error.middleware');

function leer(p12Base64, clave) {
  let p12;
  try {
    const der = forge.util.decode64(String(p12Base64 || ''));
    p12 = forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(der), String(clave || ''));
  } catch (e) {
    throw new ApiError(400, /password|MAC|Invalid/i.test(String(e && e.message)) ? 'La contraseña del certificado no es correcta' : 'El archivo no es un certificado .p12/.pfx válido');
  }
  const bolsasCert = p12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] || [];
  const bolsasClave = [
    ...(p12.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[forge.pki.oids.pkcs8ShroudedKeyBag] || []),
    ...(p12.getBags({ bagType: forge.pki.oids.keyBag })[forge.pki.oids.keyBag] || []),
  ];
  const clavePriv = bolsasClave[0] && bolsasClave[0].key;
  if (!clavePriv) throw new ApiError(400, 'El certificado no trae la clave privada');
  // El certificado de la persona: el que corresponde a la clave privada (no los de la cadena).
  const pub = forge.pki.setRsaPublicKey(clavePriv.n, clavePriv.e);
  const propio = bolsasCert.map((b) => b.cert).find((c) => c && c.publicKey && c.publicKey.n && c.publicKey.n.equals(pub.n)) || (bolsasCert[0] && bolsasCert[0].cert);
  if (!propio) throw new ApiError(400, 'El archivo no trae el certificado');
  const cadena = bolsasCert.map((b) => b.cert).filter((c) => c && c !== propio);
  const attr = (n) => { const a = propio.subject.getField(n); return a ? String(a.value) : null; };
  const serial = attr('serialNumber') || attr({ type: '2.5.4.5' }) || '';
  const ruc = (serial.match(/(\d{3,9})-?(\d)?/) || [])[0] || null;
  const certPem = forge.pki.certificateToPem(propio);
  return {
    certPem,
    cadenaPem: cadena.map((c) => forge.pki.certificateToPem(c)).join(''),
    keyPem: forge.pki.privateKeyToPem(clavePriv),
    certBase64: certPem.replace(/-----(BEGIN|END) CERTIFICATE-----/g, '').replace(/\s+/g, ''),
    titular: attr('CN') || attr('O') || null,
    ruc,
    desde: propio.validity.notBefore.toISOString().slice(0, 10),
    vence: propio.validity.notAfter.toISOString().slice(0, 10),
  };
}

module.exports = { leer };
