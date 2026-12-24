/* Firma XMLDSig que pide el SIFEN: RSA-SHA256, digest SHA-256, transformaciones
   enveloped-signature + exclusive c14n, referencia al Id del elemento firmado y el
   certificado en KeyInfo/X509Data. El DE se firma con la firma como hermana del DE
   (dentro de rDE); el evento, después de rEve. */
const { SignedXml } = require('xml-crypto');

function firmar(xml, cert, tag = 'DE') {
  const sig = new SignedXml({
    privateKey: cert.keyPem,
    publicCert: cert.certPem,
    signatureAlgorithm: 'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256',
    canonicalizationAlgorithm: 'http://www.w3.org/2001/10/xml-exc-c14n#',
    getKeyInfoContent: () => `<X509Data><X509Certificate>${cert.certBase64}</X509Certificate></X509Data>`,
  });
  sig.addReference({
    xpath: `//*[local-name(.)='${tag}']`,
    digestAlgorithm: 'http://www.w3.org/2001/04/xmlenc#sha256',
    transforms: ['http://www.w3.org/2000/09/xmldsig#enveloped-signature', 'http://www.w3.org/2001/10/xml-exc-c14n#'],
  });
  sig.computeSignature(xml, tag === 'DE' ? {} : { location: { reference: `//*[local-name(.)='${tag}']`, action: 'after' } });
  return sig.getSignedXml();
}

module.exports = { firmar };
