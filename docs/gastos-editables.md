# Corrección de gastos editables

Publicado en `https://app.eduxfac.com` el 25/12/2026 a las 21:02 de Lima (26/12/2026 02:02 UTC). Respaldo verificado en `/home/eduxadmin/gastos-editables-20261226T015711Z`. Se verificaron salud, Reportes, hashes del script y HTML, CSP y rechazo de escritura anónima (401), tanto en acceso interno como público. No se modificaron importes ni registros reales, no se ejecutaron migraciones y los demás archivos de código permanecieron iguales. Evidencia local: `outputs/gastos-editables-20261225/STATUS.json`.

El formulario de Reportes > Gerencial permite corregir monto, concepto, observaciones, estado y fecha de pago, mes y sucursal. Solo se ofrecen sucursales administradas por el usuario y el servidor verifica acceso tanto al origen como al destino.

Se corrigió un conflicto falso al volver a guardar gastos fijos: node-postgres convierte DATE a medianoche local; en la zona CET del servidor, `toISOString()` transforma el primer día del mes en el último día del mes anterior. La comparación interpretaba el gasto guardado como heredado y rechazaba su versión. Las consultas de gastos ahora conservan mes y fecha de pago como texto de calendario. También se protege el mes en los pagos de gastos anteriores al esquema fijo.

Al cambiar mes o sucursal, un registro explícito se archiva y se registra el destino dentro de la misma transacción, con auditoría y control de versión. No se sobrescribe un gasto fijo ya existente en el mismo destino y posición. Una fila heredada configura el destino sin modificar su fuente anterior. La recurrencia sigue las configuraciones activas: retirar un registro del origen puede volver a mostrar la configuración anterior en los meses que la heredan. Los pagos y fechas son propios del registro mensual; el formulario permite corregirlos al reubicar.

Los gastos con cero pueden desactivarse desmarcando Pagado. No se modifican movimientos de Caja. No requiere migraciones de base de datos.

Validación local con datos sintéticos aislados:

- 25 pruebas de gastos fijos y mensuales, incluida emulación del parseo DATE de PostgreSQL en CET, aislamiento por empresa, permisos, versiones, destino ocupado y reversión completa si falla la auditoría.
- 11 comprobaciones del navegador real, incluyendo aumento de un alquiler pagado a S/ 5.500, nueva edición a S/ 5.600 y cambio de mes y sucursal.
- Comprobaciones de sintaxis y diferencias sin espacios incorrectos.

Publicación preparada en `outputs/gastos-editables-20261225`, con respaldo del código, hashes y restauración automática ante fallos. `Publicar.ps1` pide la contraseña sudo con entrada oculta; antes de cambiar el código verifica una copia de seguridad de la base. Solo se publican `public/management-expenses.js`, `server/src/management-expenses.js` y el identificador de caché de ese script en `public/index.html`, partiendo del HTML publicado para conservar los demás cambios. La publicación requiere reiniciar únicamente EDUXFAC WEB. No se cambian importes reales durante la preparación o verificación.
