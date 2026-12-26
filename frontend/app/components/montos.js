/* Campos de plata: <input type="number" data-monto>.
   En un campo numérico, "150.000" vale 150 para el navegador. Acá los puntos de miles se ignoran al escribir y al
   pegar, y debajo del campo se muestra el monto leído. En guaraníes no hay decimales.
   data-monto="mixto": puede ser un monto o un porcentaje; solo se corrige lo que tiene forma de miles (150.000). */
(() => {
  const SEL = 'input[type="number"][data-monto]';
  const es = (el) => el instanceof HTMLInputElement && el.matches(SEL);
  const mixto = (el) => el.dataset.monto === 'mixto';

  // "Gs. 1.500.000", "1.500.000,00", "1500000" → "1500000"
  function limpiar(texto) {
    const t = String(texto).replace(/[^\d.,-]/g, '').replace(/^[.,]+/, '');
    const signo = t.startsWith('-') ? '-' : '';
    const sinDecimales = t.replace(/[.,]\d{1,2}$/, '');
    return signo + sinDecimales.replace(/\D/g, '');
  }

  function corregir(el) {
    const v = el.value;
    if (!/[.]/.test(v) || (mixto(el) && !/^-?\d{1,3}\.\d{3,}$/.test(v))) return;
    const limpio = mixto(el) ? v.replace(/\./g, '') : limpiar(v);
    if (limpio !== v) el.value = limpio;
  }

  function mostrar(el) {
    if (mixto(el) || el.closest('td')) return;
    let n = el.nextElementSibling;
    if (!n || !n.classList.contains('dova-monto-leido')) {
      if (Math.abs(Number(el.value)) < 1000) return;
      n = document.createElement('span'); n.className = 'dova-monto-leido'; n.setAttribute('aria-hidden', 'true'); el.after(n);
    }
    n.textContent = Math.abs(Number(el.value)) >= 1000 ? DovaAyudantes.fmtGs(Number(el.value)) : '';
  }

  document.addEventListener('focusin', (e) => {
    if (!es(e.target)) return;
    if (!mixto(e.target)) e.target.inputMode = 'numeric';
    mostrar(e.target);
  });
  document.addEventListener('beforeinput', (e) => {
    if (es(e.target) && !mixto(e.target) && e.data && /^[.,\s]+$/.test(e.data)) e.preventDefault();
  });
  document.addEventListener('paste', (e) => {
    if (!es(e.target) || e.target.readOnly || !e.clipboardData) return;
    const texto = e.clipboardData.getData('text').trim();
    if (mixto(e.target) && !/^\D*\d{1,3}([.]\d{3})+(,\d+)?$/.test(texto)) return;
    const limpio = limpiar(texto); if (!/\d/.test(limpio)) return;
    e.preventDefault();
    e.target.value = limpio;
    e.target.dispatchEvent(new Event('input', { bubbles: true }));
    e.target.dispatchEvent(new Event('change', { bubbles: true }));
  });
  document.addEventListener('input', (e) => { if (es(e.target)) mostrar(e.target); });
  // Antes que cualquier pantalla lea el valor.
  document.addEventListener('change', (e) => { if (es(e.target)) { corregir(e.target); mostrar(e.target); } }, true);
  document.addEventListener('submit', (e) => { e.target.querySelectorAll(SEL).forEach(corregir); }, true);
  // Con el campo elegido, la rueda del mouse le cambiaba el número sin que nadie lo note.
  document.addEventListener('wheel', (e) => {
    const el = document.activeElement;
    if (el && el === e.target && el.type === 'number') el.blur();
  }, { passive: true });
})();
