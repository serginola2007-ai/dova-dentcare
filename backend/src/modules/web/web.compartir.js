/* Nombre y descripción de la clínica dentro del HTML de su página (/c/<código>/), para la vista
   previa al compartir el enlace (WhatsApp, Facebook) y para los buscadores, que no ejecutan web.js.
   Las páginas con datos de una persona (mi turno, mi pago, mi cuenta…) no se indexan. */
const { ApiError } = require('../../middlewares/error.middleware');
const { urlPublica } = require('../../utils/enlaces');
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const PUBLICAS = new Set(['', 'index.html', 'tratamientos.html', 'equipo.html', 'primera-visita.html', 'contacto.html', 'reservar.html', 'privacidad.html']);

async function conNombre(html, slug, pagina) {
  const web = require('./web.service');
  let c = null;
  try { c = await web.clinicaPublica({ slug }); } catch (e) { if (!(e instanceof ApiError)) throw e; }
  if (!c) return { html: html.replace('</head>', '  <meta name="robots" content="noindex" />\n</head>'), encontrada: false };
  const cfg = await web.obtenerConfig(c.id);
  const nombre = esc(cfg.titulo || c.nombre);
  const actual = (html.match(/<title>([^<]*)<\/title>/) || [])[1] || '';
  const titulo = actual && actual !== 'Clínica odontológica' ? `${actual} — ${nombre}` : `${nombre} — Clínica odontológica`;
  const texto = esc(cfg.eslogan || 'Reservá tu turno online: elegí el tratamiento, el día y el horario que te queden bien.');
  const metas = [
    '<meta property="og:type" content="website" />', `<meta property="og:site_name" content="${nombre}" />`,
    `<meta property="og:title" content="${titulo}" />`, `<meta property="og:description" content="${texto}" />`,
    `<meta property="og:url" content="${esc(`${urlPublica()}/c/${slug}/${PUBLICAS.has(pagina) ? pagina : ''}`)}" />`,
    ...(PUBLICAS.has(pagina) ? [] : ['<meta name="robots" content="noindex" />']),
  ];
  // web.js agrega el nombre a document.title: con data-nombre-listo no lo repite.
  return { encontrada: true, html: html.replace(/<title>[^<]*<\/title>/, () => `<title data-nombre-listo>${titulo}</title>`).replace('</head>', () => `  ${metas.join('\n  ')}\n</head>`) };
}
module.exports = { conNombre };
