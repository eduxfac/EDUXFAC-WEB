# Optimización del buscador de productos

Estado: mejora del buscador WEB publicada y verificada el 7 de diciembre de 2026.
La publicación afecta únicamente WEB. Los índices propuestos abajo siguen siendo
un plan separado: no se crearon ni eliminaron índices en esta entrega.

## Publicación 20261207

Además de paginar antes de calcular lotes, la búsqueda y la consulta de permisos
usan una transacción corta `REPEATABLE READ READ ONLY` por petición. Se preparan
las variables de RLS y se valida la sesión una vez dentro de esa transacción;
las consultas de autorización, acceso financiero y productos comparten la misma
conexión y una vista consistente. Los permisos se consultan de nuevo en la próxima
petición: no existe caché de permisos entre usuarios, sesiones o peticiones.
Las rutas afectadas son solo GET `/api/products`, `/api/purchases/products` y
`/api/auth/permissions`. Las escrituras conservan su ruta anterior.

Se envía la respuesta después del COMMIT. Un error provoca ROLLBACK y libera la
conexión; una conexión cerrada o un contexto de otra empresa no se puede reutilizar.
`Server-Timing` permite medir duración y cantidad de consultas sin registrar datos
comerciales ni credenciales. El navegador cancela búsquedas sustituidas y al limpiar
el campo; se conservan los 180 ms de espera al escribir y la paginación de 30.

Validación de esta entrega: 82 comprobaciones aprobadas de búsqueda, interfaz,
costos, seguridad, permisos y sucursales; dos pruebas adicionales en PostgreSQL
nativo verifican READ ONLY, rechazo de escrituras, limpieza de errores, precios,
lotes y RLS con un rol sin privilegios. En el VPS se compararon tres muestras por
término contra la web activa antes de publicar, con resultados completos idénticos.

Medianas de HTTP interno del VPS, excluyendo PC e Internet:

| Término | Antes | Candidata |
|---|---:|---:|
| Panadol | 1641 ms | 243 ms |
| Abrilar | 301 ms | 123 ms |
| Limonada | 338 ms | 120 ms |
| Naproxeno | 308 ms | 109 ms |

Hubo variación entre ejecuciones, incluyendo una muestra de candidata de Abrilar
de 1745 ms; estas medianas no son una garantía de latencia por consulta. La pequeña
muestra de permisos del administrador no mostró una mejora consistente por sí sola.

Después de publicar se actualizaron y probaron las cuatro búsquedas en Chrome de
la PC del usuario, con AGUA BUENA y sin añadir productos ni guardar una venta:

| Término | Muestra anterior | Muestra después |
|---|---:|---:|
| Panadol | 3580 ms | 208 ms |
| Abrilar | 4620 ms | 816 ms |
| Limonada | 5440 ms | 1690 ms |
| Naproxeno | 2170 ms | 266 ms |

Son peticiones puntuales de Network, no promedios estables ni medidas simultáneas;
no incluyen la espera al escribir. Todas devolvieron HTTP 200 y los mismos recuentos
de productos (7, 1, 1, 7). La venta quedó vacía y el panel de desarrollo se cerró.

Se publicaron cinco archivos: `server/src/app.js`, `server/src/db.js`,
`server/src/search-read-scope.js`, `server/src/search-read-response.js` y
`public/index.html`. Se conservaron los recursos versionados de recuperación de
ventas y usuarios multisucursal. Se reinició únicamente `eduxfac-web-git`.
No hubo migraciones ni cambios de productos, stock, compras o ventas reales.

Respaldo: `/home/eduxadmin/search-improvement-20261207/backup`.
Evidencia y manifiesto: `D:\EDUX GIT\outputs\search-improvement-20261207`.
La verificación pública confirmó HTML, CSP, salud y rechazo de API sin sesión.
Para revertir, usar los tres archivos originales del respaldo y retirar únicamente
los dos módulos añadidos, según el manifiesto; reiniciar solo WEB. No reutilizar
copias de entregas anteriores para revertir esta versión.

Las siguientes secciones conservan el diagnóstico y las pruebas de laboratorio
originales de diciembre 2; su sección de servidor corresponde a aquella fecha.

La búsqueda conservaba todos sus filtros, pero agrupaba lotes de todos los productos coincidentes antes de paginar. La consulta ahora selecciona y ordena primero la página en un CTE materializado y obtiene stock, vencimiento, costos y precios para esos productos. Mantiene la prioridad de códigos exactos, nombres exactos, prefijos y coincidencias parciales, así como empresa, sucursal, RLS y precisión de costos. El navegador cancela las solicitudes anteriores cuando se cambia el texto, se limpia o se reinicia el buscador; mantiene los 180 ms ya existentes de espera al escribir. Cancelar la solicitud HTTP no garantiza cancelar una consulta SQL que el servidor ya empezó.

## Validación local

- WEB: 52 comprobaciones aprobadas de búsqueda, interfaz, vencimientos, costos y catálogos independientes; una prueba adicional en PostgreSQL nativo verifica precios por sucursal, precisión, lotes, RLS y aplicación repetible de índices.
- Ferretería: 21 comprobaciones de API de búsqueda, 8 de interfaz y 7 de presentación aprobadas. Se conserva su proyección particular, fotos y ubicación.
- El test existente `catalog-frontend.test.js` de Ferretería falla por una ruta histórica de PANEL inexistente. No se modificó esa dependencia ajena al buscador.
- Comparación SQL anterior/candidata: resultados completos idénticos en ocho escenarios, con 12.000 productos ficticios, 36.000 lotes y 12.000 precios. Incluye texto corto, nombre amplio, principio activo, página posterior, código de barras, código anterior, ausencia de resultados y otros módulos.

Medianas de cinco ejecuciones de SQL local (`EXPLAIN ANALYZE`; no incluyen HTTP, navegador ni la espera al escribir):

| Búsqueda | Anterior | Consulta nueva | Consulta nueva e índices |
|---|---:|---:|---:|
| Nombre amplio | 109,879 ms | 61,812 ms | 22,691 ms |
| Principio activo | 71,180 ms | 64,401 ms | 24,777 ms |
| Segunda página | 106,427 ms | 63,801 ms | 24,641 ms |
| Código de barras | 23,929 ms | 24,285 ms | 21,265 ms |

Son mediciones de laboratorio, no una garantía de latencia del VPS. Si el índice de precios ya está aplicado en producción, esa parte de la mejora ya puede estar presente.

## Índices propuestos

`database/online-indexes/20261202-search.json` usa el mecanismo existente de índices concurrentes. Incluye el índice de precios vigentes del plan 20261031 y un índice parcial de productos activos por sucursal. El plan reutiliza índices equivalentes y rechaza nombres incompatibles; la segunda aplicación local creó cero índices. No requiere extensiones nuevas. No se ejecuta automáticamente al iniciar la aplicación.

Primero ejecutar con la base y credenciales administrativas que correspondan, sin escribir secretos en comandos o reportes:

```text
node server/scripts/optimize-indexes.mjs --manifest=database/online-indexes/20261202-search.json --database=NOMBRE_VERIFICADO --plan
```

Solo después de revisar el plan y autorizar el cambio, usar `--apply`; comprobar después con `--verify`. La creación concurrente consume recursos aunque permita escrituras; comprobar carga y espacio antes de programarla.

## Servidor

Se comprobó acceso SSH como `eduxadmin`, con carga 0,30 / 0,24 / 0,33 y aproximadamente 6,7 GB de RAM disponible en esa muestra. Esa observación no mide la búsqueda ni descarta picos. La cuenta no dispone de acceso a la base para consultar planes y mediciones. La revisión automática rechazó probar acceso como `root` por exceder el alcance autorizado de lectura. No se reintentó ni se modificó producción.

## Aplicación y reversión pendientes

Antes de publicar: guardar copias y hashes de los archivos activos, contrastar el parche con ese código (hay otros cambios locales pendientes), medir las consultas reales con un rol autorizado, revisar el plan de índices y validar un candidato con la configuración de seguridad del servidor. Aplicar únicamente los cambios del buscador y reiniciar solo el servicio correspondiente, verificando salud y búsqueda autenticada por sucursal. No publicar el archivo local completo si arrastra cambios ajenos.

Reversión: restaurar exclusivamente las copias verificadas de `server/src/app.js` y `public/index.html` del servicio afectado y reiniciarlo. Los índices nuevos pueden permanecer sin alterar las filas; cualquier retirada requiere identificar cuáles fueron creados por esta aplicación y revisarla por separado. No borrar índices preexistentes.
