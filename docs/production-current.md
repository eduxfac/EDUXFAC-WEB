# Código vigente de producción

El código de app.eduxfac.com se capturó por lectura desde el VPS el 2026-12-26T02:52:21.025Z. Los 172 archivos de public/, server/, database/, package.json y package-lock.json se guardan conservando sus bytes, incluidos sus saltos de línea. El manifiesto SHA256 está en production-source-manifest.json.

Esta sincronización incorpora el buscador precargado de productos, su enriquecimiento de costos y ganancias y la paginación e integración que ya estaban publicadas. Incluye las pruebas de regresión correspondientes. La corrección de gastos editables permanece incluida.

La rama main y la referencia produccion/vps-20261225 identifican este estado. Las ramas históricas se conservan. La actualización de GitHub no reinicia servicios ni modifica código o datos del VPS. No se incorporan credenciales, archivos .env privados, bases de datos, certificados ni dependencias instaladas.

Validación local: 113 pruebas aprobadas de búsquedas, paginación, precarga, precios, stock, vencimientos, permisos, aislamiento entre empresas y edición de gastos. El código de producción se conserva sin cambios funcionales.
