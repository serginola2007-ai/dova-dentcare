/* Arma los manuales por rol en PDF: docs/manuales/contenido.js + img/ → frontend/docs/guias/manual-<rol>.pdf
   Uso: PLAYWRIGHT_MODULE=<ruta> CHROMIUM_PATH=<ruta> node docs/manuales/generar.js [rol] */
const fs = require('fs'); const path = require('path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const MANUALES = require('./contenido.js');
const RAIZ = path.join(__dirname, '..', '..'); const SALIDA = path.join(RAIZ, 'frontend', 'docs', 'guias');
const BLANCA = fs.readFileSync(path.join(RAIZ, 'frontend', 'iconos', 'logo-palabra-blanco.svg'), 'utf8').replace(/<\?xml[^>]*>/, '');
const FECHA = new Intl.DateTimeFormat('es-PY', { month: 'long', year: 'numeric', timeZone: 'America/Asuncion' }).format(new Date());
const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
const img = (n) => `data:image/jpeg;base64,${fs.readFileSync(path.join(__dirname, 'img', `${n}.jpg`)).toString('base64')}`;

const seccion = (s, id) => `<section class="sec" id="${id}">
  <div class="junto"><h3>${esc(s.t)}</h3>${s.p ? `<p>${esc(s.p)}</p>` : ''}
  ${s.img ? `<figure class="${s.chica ? 'chica' : ''}"><img src="${img(s.img)}" alt=""><figcaption>${esc(s.pie || '')}</figcaption></figure>` : ''}</div>
  ${s.pasos ? `<ol>${s.pasos.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>` : ''}
  ${s.lista ? `<table>${s.lista.map(([a, b]) => `<tr><th>${esc(a)}</th><td>${esc(b)}</td></tr>`).join('')}</table>` : ''}
  ${s.preguntas ? `<dl>${s.preguntas.map(([a, b]) => `<div><dt>${esc(a)}</dt><dd>${esc(b)}</dd></div>`).join('')}</dl>` : ''}
  ${s.nota ? `<p class="nota">${esc(s.nota)}</p>` : ''}${s.ojo ? `<p class="nota ojo"><strong>Importante.</strong> ${esc(s.ojo)}</p>` : ''}
</section>`;

const css = (titulo) => `
@page{size:A4;margin:20mm 18mm 20mm;@bottom-left{content:"DOVA · Manual de ${titulo}";font:8pt Inter,sans-serif;color:#5B6663}@bottom-right{content:counter(page);font:8pt Inter,sans-serif;color:#5B6663}}
@page tapa{margin:0;@bottom-left{content:none}@bottom-right{content:none}}
*{box-sizing:border-box}body{margin:0;font:11pt/1.5 Inter,"Segoe UI",sans-serif;color:#24292C;-webkit-print-color-adjust:exact}
.tapa{page:tapa;width:210mm;height:297mm;background:#24292C;color:#fff;padding:26mm 22mm;display:flex;flex-direction:column;break-after:page}
.tapa svg{height:15mm;width:auto;align-self:flex-start}.tapa h1{font-size:40pt;line-height:1.1;font-weight:600;margin:auto 0 5mm;letter-spacing:-.02em}
.tapa p{font-size:14pt;margin:0;color:#D5DBD8;max-width:130mm}.tapa .de{font-size:14pt;color:#6DB592;margin:0 0 3mm}.tapa footer{margin-top:auto;font-size:10pt;color:#AEB7B3}
h2{font-size:21pt;font-weight:600;letter-spacing:-.01em;margin:0 0 6mm;padding-bottom:3mm;border-bottom:.6mm solid #3E7C62;break-after:avoid}
.grupo{break-before:page}h3{font-size:14pt;font-weight:600;margin:0 0 2mm;break-after:avoid}
.sec{margin:0 0 9mm}.junto{break-inside:avoid}p{margin:0 0 3mm}
figure{margin:3mm 0 4mm}figure img{display:block;width:100%;max-height:90mm;object-fit:contain;object-position:left top;border:.25mm solid #CFD6D2;border-radius:1.5mm;width:auto;max-width:100%}
figure.chica img{max-height:74mm;max-width:118mm}figcaption{font-size:9pt;color:#5B6663;margin-top:1.5mm}
ol{margin:0 0 3mm;padding-left:7mm}li{margin-bottom:1.6mm;padding-left:1mm;break-inside:avoid}li:first-child{break-after:avoid}li:last-child{break-before:avoid}li::marker{color:#3E7C62;font-weight:600}
table{width:100%;border-collapse:collapse;margin:0 0 4mm}tr{break-inside:avoid}tr:first-child{break-after:avoid}tr:last-child{break-before:avoid}th,td{text-align:left;vertical-align:top;padding:2mm 0;border-bottom:.2mm solid #DDE3E0}th{width:52mm;padding-right:5mm;font-weight:600}
.nota{background:#EEF4F1;padding:3mm 4mm;border-radius:1.5mm;break-inside:avoid;break-before:avoid}.ojo{background:#FBF1DF}
dl{margin:0}dl div{break-inside:avoid;margin-bottom:4mm}dt{font-weight:600}dd{margin:0}
.indice{break-after:page}.indice a{color:inherit;text-decoration:none;display:flex;gap:2mm;align-items:baseline}.indice .g{font-weight:600;margin-top:3.2mm}.indice .s{padding-left:6mm;font-size:10pt;line-height:1.55;color:#414A47}
.indice i{flex:1;border-bottom:.2mm dotted #A9B3AF}.dos ul{margin:0 0 3mm;padding-left:6mm}`;

function html(m, pags = {}) {
  const pag = (id) => (pags[id] ? `<i></i><span>${pags[id]}</span>` : '<i></i><span>0</span>');
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Manual de ${m.titulo} · DOVA</title><style>${css(m.titulo)}</style></head><body>
  <div class="tapa">${BLANCA}<h1><span class="de" style="display:block">Manual de uso</span>${esc(m.titulo)}</h1><p>${esc(m.bajada)}</p><footer>${FECHA[0].toUpperCase()}${FECHA.slice(1)} · Las capturas usan una clínica y pacientes inventados.</footer></div>
  <div class="indice"><h2>Contenido</h2><a class="g" href="#g-tu"><span>Tu puesto en DOVA</span>${pag('g-tu')}</a>
  ${m.grupos.map((g, i) => `<a class="g" href="#g${i}"><span>${esc(g.grupo)}</span>${pag(`g${i}`)}</a>${g.secciones.map((s, j) => `<a class="s" href="#s${i}-${j}"><span>${esc(s.t)}</span>${pag(`s${i}-${j}`)}</a>`).join('')}`).join('')}</div>
  <div id="g-tu"><h2>Tu puesto en DOVA</h2><h3>Tu rutina</h3><table>${m.dia.map(([a, b]) => `<tr><th>${esc(a)}</th><td>${esc(b)}</td></tr>`).join('')}</table>
  <div class="dos"><h3 style="margin-top:8mm">Lo que este rol no puede hacer</h3><ul>${m.noPuede.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div><p class="nota">${esc(m.noPuedeNota)}</p>
  <p class="nota">Según el plan de la clínica y los permisos de cada persona, algunas funciones pueden no aparecer.</p></div>
  ${m.grupos.map((g, i) => `<div class="grupo" id="g${i}"><h2>${esc(g.grupo)}</h2>${g.secciones.map((s, j) => seccion(s, `s${i}-${j}`)).join('')}</div>`).join('')}
  </body></html>`;
}

// Página de cada título: se lee del PDF ya armado (destinos de los enlaces del índice).
function paginas(buf) {
  const tmp = path.join(require('os').tmpdir(), `manual-${process.pid}.pdf`); fs.writeFileSync(tmp, buf);
  const r = require('child_process').execFileSync('python3', ['-I', '-c', `
import json,sys
from pypdf import PdfReader
r=PdfReader(sys.argv[1]); print(json.dumps({k.lstrip('/'):r.get_destination_page_number(d)+1 for k,d in r.named_destinations.items()}))`, tmp]).toString();
  fs.unlinkSync(tmp); return JSON.parse(r);
}

(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH }); fs.mkdirSync(SALIDA, { recursive: true });
  for (const [rol, m] of Object.entries(MANUALES)) {
    if (process.argv[2] && process.argv[2] !== rol) continue;
    const p = await b.newPage();
    const pdf = async (h) => { await p.setContent(h, { waitUntil: 'load' }); return p.pdf({ preferCSSPageSize: true, printBackground: true, tagged: true, outline: true }); };
    const pags = paginas(await pdf(html(m))); const final = await pdf(html(m, pags));
    fs.writeFileSync(path.join(SALIDA, `manual-${rol}.pdf`), final); console.log(rol, `${Math.round(final.length / 1024)} KB`); await p.close();
  }
  await b.close();
})();
