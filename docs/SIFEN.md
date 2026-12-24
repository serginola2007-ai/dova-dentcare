# Factura electrónica (SIFEN / e-Kuatia)

DOVA puede emitir la factura electrónica de cada clínica según el Manual Técnico v150 del SIFEN. Mientras una clínica no la active, DOVA sigue emitiendo **comprobantes internos** (sin valor fiscal), como siempre.

## Qué tiene que tener la clínica

1. **Habilitación como facturador electrónico** ante la DNIT (solicitud en Marangatu).
2. **Timbrado electrónico**: número (8 dígitos) y fecha de inicio de vigencia.
3. **CSC** (código de seguridad del contribuyente) y su **ID**: los da Marangatu. Hay uno para el ambiente de pruebas y otro para producción.
4. **Certificado digital** (.p12 o .pfx) a nombre de la clínica, emitido por un prestador de servicios de certificación habilitado, y su contraseña.
5. Sus datos fiscales: RUC con dígito verificador, razón social, tipo de contribuyente, actividad económica (código y descripción, como figuran en el RUC) y dirección con departamento, distrito y ciudad.

## Cómo se activa (Facturación → Configuración)

1. «Datos del consultorio»: RUC (ej. 80012345-6), razón social, timbrado, vencimiento y dirección.
2. «Numeración»: establecimiento y punto de expedición del timbrado electrónico.
3. «Factura electrónica (SIFEN)»: ambiente, tipo de contribuyente, actividad, ubicación, número de casa, inicio del timbrado, ID y CSC.
4. Cargar el certificado y su contraseña. DOVA muestra el titular y el vencimiento, y avisa si el RUC del certificado no coincide.
5. «Probar conexión con el SIFEN»: consulta el RUC de la clínica con el certificado.
6. «Activar factura electrónica». Empezar en **ambiente de pruebas** y hacer las pruebas que pide la DNIT; después, cambiar a producción (con el CSC de producción).

## Cómo funciona

- Al emitir, DOVA valida los datos antes de guardar. Si el SIFEN no los aceptaría, no se guarda la factura y se explica qué falta.
- Cada factura se arma, se firma con el certificado (RSA-SHA256), lleva su QR y se manda al SIFEN (recepción sincrónica).
  - **Aprobada**: queda con su CDC; el PDF y el ticket son el KuDE (QR, CDC y leyendas).
  - **Rechazada**: se ve el motivo en el detalle. Se corrigen los datos del cliente y se pulsa «Enviar de nuevo» (sale con un CDC nuevo).
  - **Sin conexión**: la factura queda guardada y DOVA la reintenta cada 5 minutos (y con el cron), dentro de las 72 h. Si ya había salido, primero consulta por el CDC para no duplicarla.
- **Anular** una aprobada manda el evento de **cancelación** (hasta 48 h después de aprobada). Pasado ese plazo se emite una nota de crédito electrónica.
- **Nota de crédito electrónica**: botón «Nota de crédito» en una factura aprobada, total o parcial. Va asociada por el CDC, con su propio PDF. Si el SIFEN la rechaza, queda anulada y su número se inutiliza. Una factura con notas de crédito ya no se anula. La devolución del dinero se registra aparte, en Caja.
- Anular una que nunca se aprobó manda el evento de **inutilización** de su número.
- En ambiente de pruebas, el nombre del emisor sale como exige la DNIT («DE generado en ambiente de prueba - sin valor comercial ni fiscal»).
- El CSC, el certificado y su contraseña se guardan cifrados (AES-256-GCM, `utils/secretos.js`) y nunca vuelven al navegador.

## Todavía no incluye

- Envío por lotes (se usa la recepción de a un documento) y envío del XML al correo del cliente.

## Antes de ofrecerlo a una clínica

DOVA se probó contra un SIFEN falso local (`backend/tests/sifen.test.js`, `tests/ui-sifen.js`): firma, QR, CDC, aprobación, rechazo, reintentos, cancelación e inutilización. **Falta probarlo con el ambiente de pruebas real de la DNIT**, con el certificado, el timbrado y el CSC de prueba de una clínica piloto. Hasta entonces, la página de DOVA sigue diciendo «comprobantes».

Código: `backend/src/modules/sifen/` (servicio, certificado, firma, QR y cliente SOAP). XML con `facturacionelectronicapy-xmlgen` (MIT). Variable `SIFEN_URL_BASE` solo para pruebas.
