# Ajuste manual por vencimiento

Publicado en app.eduxfac.com el 21/12/2026 por instrucción del usuario.

Guardar ajuste reutiliza el registro de cantidades y movimientos del conteo Excel.
Los aumentos van al lote real con vencimiento más lejano y conservan su costo.
Las disminuciones consumen primero los lotes reales con vencimiento más próximo;
después los reales sin vencimiento y finalmente los saldos automáticos o sin lote.
Sin lotes reales, el aumento utiliza saldo sin lote, sin inventar número ni fecha.
Los saldos históricos de AJUSTE-MANUAL no se reparan retroactivamente.
Excel conserva su selección por fecha de ingreso.

Validación local: 31 pruebas aprobadas con PostgreSQL WASM aislado, incluyendo
costos, cantidades decimales, auditoría, aislamiento entre empresas, reversión
transaccional y regresión del conteo Excel.

Despliegue limitado a server/src/app.js y server/src/manual-stock-plan.js.
Respaldo: /home/eduxadmin/manual-stock-expiry-20261221T2135/backup.
El script de despliegue verifica hashes y revierte automáticamente ante fallo.
Salud interna/pública y página de inventario: HTTP 200; ajuste sin sesión: 401.
Servicio eduxfac-web-git activo y conexión a base verificada. Sin migraciones.
No se ejecutaron ajustes de prueba sobre datos de producción.

SHA256 publicado:

- app.js: d233e6e23686801be7d8abec6b69a1c98b7b0c5c5ec115495753e180b18bce59
- manual-stock-plan.js: c117d82790fd7b072cd63aa160ffeb66dd4ab4c45689a6bc4f0e9ac52b2eb57f
