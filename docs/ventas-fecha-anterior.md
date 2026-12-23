# Ventas con fecha anterior

Cambio preparado en desarrollo el 23/12/2026 para EDUXFAC WEB.

- El administrador de la sucursal seleccionada puede elegir hoy o cualquier fecha anterior válida.
- Los demás perfiles conservan el registro solo para hoy. El servidor comprueba el rol vigente de esa sucursal y rechaza fechas futuras o inválidas.
- Se usa el día de Perú. Al completar una venta o cambiar de usuario, sucursal o día, el selector vuelve a hoy.
- La fecha elegida se guarda en `ventas.created_at`, que es la fecha usada por los reportes, los tickets y el flujo existente de emisión electrónica. No cambia documentos ya emitidos ni elimina validaciones del proveedor de comprobantes.
- Por confirmación del usuario, la venta y el cobro corresponden a la misma fecha elegida. El movimiento de ingreso lleva esa fecha y se vincula a una sesión propia de esa fecha operativa, sin aumentar el saldo de la caja de hoy.
- Si existe una sesión diaria propia abierta de la fecha elegida en la caja seleccionada, se utiliza esa sesión. Si no existe, se abre una sesión adicional con monto inicial cero y fecha operativa histórica. Un cierre anterior permanece intacto; el registro adicional aparece en el historial del día elegido y queda pendiente de cierre. No se exige abrir la caja de hoy para registrar una venta anterior.
- La sesión adicional conserva el instante real de apertura y se audita como `ABRIR_CAJA_REGISTRO_ANTERIOR`. El detalle de caja muestra el día operativo y la confirmación de venta indica la fecha del cobro.
- Las ventas de hoy y los movimientos manuales siguen exigiendo una sesión abierta para hoy. La salida de stock se procesa al ingresar la venta.
- La auditoría conserva su instante real de registro e incluye fecha elegida, día de registro, indicador de fecha anterior y sesión de caja.
- La fecha forma parte del contenido protegido contra reintentos duplicados. Reenviar el mismo checkout conserva el resultado original; cambiar su fecha con el mismo identificador produce conflicto.

Validación local: `node --test --test-isolation=none tests/sale-date.test.js` (3 pruebas aprobadas, con selector simulado y API/SQL real sobre PGlite aislado en memoria). Se verifican fecha de movimiento, historial del día elegido, reutilización de sesión abierta, conservación íntegra del cierre previo, sesión adicional, registro sin caja de hoy, saldo de hoy, permisos por sucursal, reversión ante pago inválido y reintentos sin duplicados. No se utilizaron datos reales. Sin migraciones ni instaladores. Publicado en app.eduxfac.com el 23/12/2026 a las 11:35 (Perú). Respaldo: `/home/eduxadmin/deploy-sale-date-20261223T163500Z/backup`. Se verificaron salud y base de datos, página de ventas, hashes de archivos públicos, CSP y rechazo de registro sin autenticación, por acceso interno y público. Antes de publicar se aprobaron también las 11 pruebas de rutas y seguridad.
