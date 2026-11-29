# Puesta en marcha de una clínica nueva

Guía para dar de alta una clínica en DOVA y pasar sus datos. Tiempo estimado: una tarde.

## 1. Alta (lo hace el proveedor)

1. Entrar a DOVA con el usuario proveedor → **Administración → Plataforma → + Nueva clínica**.
2. Completar nombre, código (por ejemplo `sonria`), plan y mensualidad.
3. Anotar la **clave temporal del admin**: no se vuelve a mostrar. Se pide cambiarla al primer ingreso.
4. Pasarle a la clínica: el enlace `https://dova.onrender.com/mecanico/?clinica=<código>`, el usuario `admin` y la clave temporal.
5. Firmar el contrato (`docs/legal/contrato-servicio.md`) antes de cargar pacientes reales.

## 2. Configuración básica (la hace la clínica con el admin)

DOVA muestra en **Inicio** una lista de «Puesta en marcha» que se tilda sola a medida que se completa:

| Paso | Dónde |
|---|---|
| Datos de la clínica (dirección, teléfono, horario) | Configuración |
| Odontólogos y su horario | Catálogo → Odontólogos |
| Tratamientos y precios | Catálogo → Tratamientos y precios → **Importar desde Excel** |
| Sillones | Operaciones → Agenda |
| Usuarios del personal | Usuarios |
| Datos para los comprobantes (RUC, razón social) | Facturación → Configuración |
| Pacientes | Pacientes → **Importar desde Excel** |

## 3. Pasar los datos que ya tienen

### Lista de precios
Catálogo → Tratamientos y precios → **Importar desde Excel**. Columnas mínimas: `Tratamiento` y `Precio`. Opcionales: `Categoría`, `Duración`, `Descripción`. Si un tratamiento ya existe con el mismo nombre, se puede no tocarlo o actualizar su precio.

### Pacientes
Pacientes → **Importar desde Excel**. Columnas mínimas: `Nombre` y `Apellido` (o una sola `Nombre completo`). Conviene traer la `C.I.`: evita duplicados.

DOVA reconoce los títulos más comunes (C.I., cédula, documento; teléfono, celular; etc.), así que en general se puede subir la planilla tal cual. Antes de guardar muestra una revisión con los errores por fila.

**Saldo anterior:** si la clínica sabe cuánto debía cada paciente, se suma la columna `Saldo anterior` (solo el número). Entra a la cuenta del paciente como «Saldo anterior a DOVA (importado)», una sola vez: volver a subir la misma planilla no lo duplica. Hace falta el permiso de ajustes de cuenta (el admin lo tiene).

### Lo que no se importa
- Historias clínicas viejas en papel: se escanean y se suben como estudio en la ficha del paciente, o se resume lo importante en la primera evolución.
- Turnos futuros: se cargan en la agenda a mano (o con el acceso rápido «Nuevo turno»).

## 4. Antes de atender el primer paciente

- [ ] Cada persona entra con su propio usuario.
- [ ] La caja del día se abre en Caja.
- [ ] Probar un turno completo: reservar → confirmar → atender (se carga solo a la cuenta) → cobrar.
- [ ] Si van a usar WhatsApp automático, seguir `docs/WHATSAPP.md`. Mientras tanto, los recordatorios salen con un toque desde el WhatsApp de recepción.

## 5. Para mostrar DOVA (demostración)

Plataforma → + Nueva clínica (por ejemplo «Clínica Demo», código `demo`) → **Cargar datos de ejemplo**. Crea 36 pacientes, agenda de 8 semanas, cobros, cuotas (una vencida), presupuestos, odontogramas e inventario (algunos bajo el mínimo), y dos usuarios para mostrar cada rol (recepción y odontóloga), con su clave.

Todo es inventado. Los teléfonos de ejemplo empiezan con 0900 y DOVA se niega a mandarles mensajes; los correos terminan en `.invalid` y tampoco se envían. Los envíos automáticos de esa clínica quedan apagados.

## 6. Si la clínica se va

Configuración → **Tus datos → Descargar todos los datos (Excel)**: una hoja por tema, sin contraseñas. Según los términos, tiene 30 días para descargarlos antes de que se eliminen.
