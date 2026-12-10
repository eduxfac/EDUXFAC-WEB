# Una cuenta con permisos configurables en varias sucursales

Cambio publicado y verificado en https://app.eduxfac.com el 7 de diciembre de 2026.
Publicación autorizada por el usuario; respaldo en
`/home/eduxadmin/web-multibranch-20261207/backup`. Se reinició únicamente WEB.
Páginas, recursos, CSP y autenticación comprobados localmente en el VPS y desde
Internet. Manifiesto y comprobación pública en `outputs/web-multibranch-20261207`.

El modelo y las API de usuarios ya admiten `asignaciones[]`. El formulario anterior
enviaba una sola sucursal y al editar tomaba únicamente `asignaciones[0]`, eliminando
los demás accesos al guardar. Se reemplazó por selección de varias sucursales con
un rol por sucursal, tanto al crear como al editar. No requiere migración de datos.

Para una empresa con cuatro sucursales:

1. Crear o editar el usuario y marcar las sucursales autorizadas.
2. Mantener un rol no administrador si se desean permisos personalizados.
3. En la lista de usuarios, pulsar **Permisos** junto a esa cuenta.
4. Activar **Compras: Ver y Crear**, **Proveedores: Ver** para elegir un proveedor
   existente, y los demás módulos y acciones que decida el administrador.
5. Guardar. El operador usa su único usuario y contraseña y el selector superior
   para elegir la sucursal que recibirá cada compra y su stock.

Los permisos personalizados se aplican a todas las sucursales asignadas al usuario.
Administrador concede acceso total y no admite restringir módulos; no asignarlo
en ninguna sucursal cuando se desean permisos configurables. Crear productos o
proveedores requiere sus respectivos permisos. No se conceden automáticamente.

El buscador de Compras ahora consulta `/api/purchases/products`, protegido por
Compras: Ver, para no exigir Ventas: Ver. Reutiliza exactamente la consulta y los
controles existentes de empresa, sucursal, catálogo y acceso financiero. La ruta
de Ventas conserva su permiso propio.

Verificación: 40 pruebas de API/regresión; prueba de navegador con empresa y cuatro
sucursales ficticias que crea y edita una cuenta, configura sus permisos y registra
compras en las cuatro sin permisos de Ventas ni Administración. Se verifican
contraseña conservada, revocación inmediata, rechazo de sucursales no asignadas y
de otra empresa, así como la presentación de los controles en móvil.

Archivos de aplicación: `public/index.html`, `public/user-branch-access.js`,
`public/user-branch-access.css`, y un alias de ruta en `server/src/app.js`.
Evidencia local: `D:\EDUX GIT\outputs\web-multibranch-20261207`.
La publicación incluyó los dos recursos nuevos y el alias de servidor;
se preservaron los otros cambios publicados y los cambios locales pendientes.
No se crearon ni modificaron
usuarios, claves, permisos ni compras de la empresa real 20606624043.
