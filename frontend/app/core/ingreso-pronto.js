/* Muestra el ingreso apenas se puede, sin esperar a que bajen todas las pantallas: mientras la persona escribe, DOVA termina de cargar.
   Si toca «Ingresar» antes, espera y entra solo. El router toma este mismo formulario (iniciarSesionUI), así no se pierde lo escrito. */
(() => {
  const raiz = document.getElementById('login-root');
  let abierta = false; try { abierta = !!sessionStorage.getItem('dova_pestana'); } catch (_e) { /* sin almacenamiento */ }
  if (!raiz || abierta || new URLSearchParams(location.search).get('ventana')) return; // al recargar con la sesión abierta no se pide nada
  raiz.innerHTML = DovaIngreso.vistaLogin();
  const form = document.getElementById('form-login'); const boton = form.querySelector('[type=submit]');
  const esperar = (e) => { e.preventDefault(); e.stopImmediatePropagation(); raiz.dataset.enviar = '1'; boton.disabled = true; boton.textContent = 'Abriendo DOVA…'; };
  form.addEventListener('submit', esperar);
  window.DovaIngresoPronto = {
    tomar() {
      delete window.DovaIngresoPronto;
      if (!form.isConnected) return null;
      form.removeEventListener('submit', esperar); boton.disabled = false; boton.textContent = 'Ingresar';
      return { enviar: raiz.dataset.enviar === '1' ? () => form.requestSubmit(boton) : null };
    },
  };
})();
