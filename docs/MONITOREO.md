# Monitoreo de DOVA

Tres capas, de la más simple a la más detallada.

## 1. Monitor externo (UptimeRobot, gratis) — avisa si DOVA se cae

1. Crear una cuenta en https://uptimerobot.com con s.dova.py@gmail.com.
2. **Add New Monitor** →
   - Monitor Type: **HTTP(s)**
   - Friendly Name: `DOVA`
   - URL: `https://dova.onrender.com/api/health/completo`
   - Monitoring Interval: **5 minutes**
3. En **Alert Contacts**, dejar el correo y, si se quiere, agregar la app de UptimeRobot en el celular (avisos push).
4. Guardar.

`/api/health/completo` prueba el servidor **y** la base de datos: responde 200 si todo está bien y 503 si la base no contesta. No muestra datos internos.

> Con el plan gratis de Render el servidor se duerme a los 15 minutos sin pedidos y tarda cerca de un minuto en despertar. El monitor cada 5 minutos lo mantiene despierto: Render da 750 horas gratis por mes, que alcanzan para un solo servicio encendido todo el mes. Lo que no se arregla con el monitor es la base gratis, que vence a los 30 días: para clínicas reales hay que pasar al plan pago (`render-pago.yaml`).

`/api/health` (sin «completo») es el que usa Render para saber si el servidor arrancó: no depende de la base, así una caída corta de la base no reinicia el servidor.

## 2. Plataforma → Estado del sistema

Solo para el usuario proveedor. Muestra:

- si la base responde y en cuánto tiempo;
- hace cuánto arrancó el servidor, memoria y versión (commit);
- qué servicios están configurados (WhatsApp, correo, push, cobro online);
- los últimos 50 errores inesperados: cuándo, qué pedido (sin ids ni datos de pacientes) y la **referencia**.

Cuando hay errores, DOVA avisa a los proveedores con la campanita (y push, si está activado), como mucho una vez cada 15 minutos.

## 3. Registro de Render

Cada error inesperado se escribe en el registro con su referencia: `[error a1b2c3d4] GET /api/...`. Para ver el detalle completo: Render → servicio `dova` → **Logs** → buscar la referencia que muestra el aviso o la pantalla del usuario («referencia a1b2c3d4»).

## Copias de seguridad

Ver `docs/COPIAS.md`. Si faltan los secretos, la corrida diaria de GitHub sale en **rojo** y GitHub manda un correo: no ignorarlo.
