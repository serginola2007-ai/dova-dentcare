/* DOVA — ayudantes comunes a todas las pantallas (objeto global DovaAyudantes).
   - esc(texto): escapa un texto antes de ponerlo en innerHTML. SIEMPRE usarlo con datos del usuario o del servidor.
   - fmtPct(numero): "59,4%" (coma y un decimal como mucho).
   - fmtGs(monto): "Gs. 200.000" (sin decimales, con espacio duro para que no se corte).
   - fmtFecha(fecha): "15/10/2026". hoyPy(): la fecha de hoy en Paraguay, "2026-10-15".
   - toast(mensaje, tipo): aviso breve abajo a la derecha. tipo: 'info' | 'ok' | 'error'.
   - manejarError(funcion): corre la función y, si falla, muestra el error en un aviso.
   - abrirModal(html): abre una ventana de diálogo; los botones con data-cerrar-modal la cierran. */
const DovaAyudantes = (() => {
  function fmtPct(n) { const v = Number(n); return Number.isFinite(v) ? `${v.toLocaleString('es-PY', { maximumFractionDigits: 1 })}%` : '-'; }
  function fmtGs(n) { const v = Number(n || 0); return Number.isFinite(v) ? 'Gs.\u00a0' + Math.round(v).toLocaleString('es-PY') : '-'; } // el guaraní no usa decimales
  // Un día calendario ('AAAA-MM-DD') se arma en hora LOCAL: new Date('2026-01-05')
  // lo toma como medianoche UTC y en Paraguay (UTC-3) mostraba el 4/1.
  function fmtFecha(f) {
    if (!f) return '-';
    const m = String(f).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (m) return `${m[3]}/${m[2]}/${m[1]}`; // siempre dos cifras: las columnas quedan parejas
    return new Date(f).toLocaleDateString('es-PY', { day: '2-digit', month: '2-digit', year: 'numeric' });
  }
  // "Hoy" en Paraguay (con toISOString() era el día UTC: después de las 21 h ya daba mañana).
  function hoyPy() { return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Asuncion' }).format(new Date()); }
  function esc(s) { return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

  function toast(msg, tipo = 'info') {
    // Aviso al estilo de las notificaciones de Windows: tarjeta abajo a la derecha (estilos: .dova-toast).
    let cont = document.getElementById('dova-toasts');
    if (!cont) {
      cont = document.createElement('div');
      cont.id = 'dova-toasts';
      cont.setAttribute('role', 'status');
      cont.setAttribute('aria-live', 'polite');
      document.body.appendChild(cont);
    }
    const el = document.createElement('div');
    el.className = `dova-toast dova-toast-${['error', 'ok'].includes(tipo) ? tipo : 'info'}`;
    const ico = document.createElement('span');
    ico.className = 'dova-toast-ico';
    ico.setAttribute('aria-hidden', 'true');
    const txt = document.createElement('span');
    txt.className = 'dova-toast-txt';
    txt.textContent = msg;
    el.append(ico, txt);
    cont.appendChild(el);
    setTimeout(() => el.remove(), 4000);
  }

  async function manejarError(fn) {
    try { return await fn(); } catch (e) { toast(e.message || 'Ocurrió un error', 'error'); throw e; }
  }


  // ---------------- MODAL genérico ----------------
  function abrirModal(html) {
    // Si la vista no trae su propio contenedor de modales, se crea uno al
    // final del body (antes se usaba el body entero y abrir un modal en una
    // sección sin #modal-root borraba toda la página).
    let root = document.getElementById('modal-root');
    if (!root) {
      root = document.createElement('div');
      root.id = 'modal-root';
      document.body.appendChild(root);
    }
    root.innerHTML = `
      <div class="dova-modal-overlay">
        <div class="dova-modal-box">${html}</div>
      </div>`;
    root.querySelectorAll('[data-cerrar-modal]').forEach((b) => b.addEventListener('click', () => { root.innerHTML = ''; }));
    mostrarErrores(root.querySelector('.dova-modal-box'));
  }
  // En un cuadro largo, el mensaje de error aparecía abajo, fuera de la vista o tapado por los botones: se lleva a la vista.
  function mostrarErrores(caja) {
    let visto = '';
    new MutationObserver(() => {
      const e = Array.from(caja.querySelectorAll('[data-error], .dova-error-text')).find((x) => x.offsetParent && x.textContent.trim());
      const texto = e ? e.textContent : '';
      if (e && texto !== visto) e.scrollIntoView({ block: 'nearest' });
      visto = texto;
    }).observe(caja, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['style', 'hidden'] });
  }

  /* Cada etiqueta queda unida a su campo: tocar el nombre lo selecciona, y los lectores de pantalla y los
     gestores de contraseñas saben qué es. Sirve para todo el HTML que escribe <label>Texto</label><input>. */
  let nEtiqueta = 0;
  function unirEtiquetas(raiz) {
    raiz.querySelectorAll('label:not([for])').forEach((l) => {
      if (l.querySelector('input, select, textarea')) return;
      const sig = l.nextElementSibling;
      const campo = sig && (sig.matches('input, select, textarea') ? sig : sig.querySelectorAll('input, select, textarea').length === 1 ? sig.querySelector('input, select, textarea') : null);
      if (!campo || campo.type === 'hidden') return;
      if (!campo.id) { nEtiqueta += 1; campo.id = `campo-${nEtiqueta}`; }
      l.htmlFor = campo.id;
    });
    // Campo dentro de una tabla: su nombre es el título de la columna (y la fila, si empieza con un texto).
    raiz.querySelectorAll('td input:not([aria-label]):not([type=hidden]), td select:not([aria-label]), td textarea:not([aria-label])').forEach((campo) => {
      if (campo.labels && campo.labels.length) return;
      const td = campo.closest('td'); const th = td.closest('table').querySelectorAll('thead th')[td.cellIndex]; const col = th ? th.textContent.trim() : '';
      const primera = td.parentElement.cells[0]; const fila = primera !== td && !primera.querySelector('input, select') ? primera.textContent.trim().slice(0, 60) : '';
      const nombre = [fila, col || campo.placeholder].filter(Boolean).join(': '); if (nombre) campo.setAttribute('aria-label', nombre);
    });
  }
  let pendiente = false;
  const programar = () => { if (pendiente) return; pendiente = true; requestAnimationFrame(() => { pendiente = false; unirEtiquetas(document); }); };
  const observar = () => { unirEtiquetas(document); new MutationObserver((l) => { if (l.some((m) => m.addedNodes.length)) programar(); }).observe(document.body, { subtree: true, childList: true }); };
  if (document.body) observar(); else document.addEventListener('DOMContentLoaded', observar);

  // Número para wa.me. Igual que normalizarTelefonoPy del backend (los compara tests/telefonos.test.js).
  function telWhatsapp(tel) {
    if (!tel) return null;
    const numeros = String(tel).replace(/\b(int|interno|ext|extensi[oó]n)\b[.:\s]*\d+/gi, ' ').split(/[/,;|\n]|\s-\s|\s(?:y|o|e)\s/i).map((x) => {
      let d = x.replace(/\D/g, '').replace(/^00/, '');
      if (!d) return null;
      // Dos celulares pegados con un espacio: "0981123456 0971222333".
      const dos = /^(09\d{8})09\d{8}$/.exec(d); if (dos) d = dos[1];
      if (d.startsWith('595')) d = d.slice(3).replace(/^0/, ''); else if (d.startsWith('0')) d = d.slice(1); else if (d.length > 10) return d; // otro país
      if (d.startsWith('9')) return d.length === 9 ? `595${d}` : null; // celular: 9 cifras justas
      return d.length >= 8 && d.length <= 10 ? `595${d}` : null; // línea fija
    }).filter(Boolean);
    return numeros.find((n) => n.startsWith('5959')) || numeros[0] || null;
  }

  // Aviso (no bloquea) cuando a un celular le faltan o le sobran cifras: con ese número no llega ningún mensaje.
  const TELEFONO = 'input[name="telefono"], input[name="whatsapp"], input[name="responsableTelefono"], #np-telefono, #rap-tel, #res-wa, #mi-wa-numero';
  document.addEventListener('change', (e) => {
    if (!e.target.matches || !e.target.matches(TELEFONO)) return;
    const mal = /\d/.test(e.target.value) && !telWhatsapp(e.target.value);
    let n = e.target.nextElementSibling;
    if (!n || !n.classList.contains('dova-monto-leido')) { if (!mal) return; n = document.createElement('span'); n.className = 'dova-monto-leido dova-aviso-tel'; n.setAttribute('role', 'status'); e.target.after(n); }
    n.textContent = mal ? 'Revisá el número: un celular tiene 10 cifras (0981 123 456).' : '';
  });

  // «1 turno», «3 turnos»: cant(n, 'turno(s) pendiente(s)'). Nunca mostrar «(s)» a una persona.
  function cant(n, texto, fuerte) {
    const uno = Number(n) === 1;
    const t = texto.replace(/ón\(es\)/g, uno ? 'ón' : 'ones').replace(/\((s|es)\)/g, (_t, fin) => (uno ? '' : fin));
    const num = Number(n).toLocaleString('es-PY'); return `${fuerte ? `<strong>${num}</strong>` : num} ${t}`;
  }

  return { cant, telWhatsapp, fmtGs, fmtPct, fmtFecha, hoyPy, esc, toast, manejarError, abrirModal };
})();
window.DovaAyudantes = DovaAyudantes;
