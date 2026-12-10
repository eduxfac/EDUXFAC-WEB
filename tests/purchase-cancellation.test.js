import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
const {createFixture,ids}=await import(process.env.EDUXFAC_CATALOG_NATIVE==='yes'?'./helpers/catalog-native-fixture.js':'./helpers/isolated-web.js');

test('anulación de compras: permisos, reversión, historial y documento reutilizable',async t=>{
 const f=await createFixture();t.after(()=>f.close());
 const request=(url,o={})=>f.request(url,{token:f.tokenA,...o});
 const supplier=(await f.query("insert into proveedores(empresa_id,ruc,razon_social) values($1,'20999999999','Proveedor anulación') returning id",[ids.empresaA])).rows[0].id;
 const body={sucursal_id:ids.sucursalA,proveedor_id:supplier,tipo_documento:'FACTURA',serie:'F001',numero:'0009',fecha:'2026-12-08',tipo_compra:'Mercadería',moneda:'PEN',items:[{producto_id:ids.productoA,cantidad:4,costo_unitario:2.12345678,precio_venta:4,numero_lote:'CANCEL-TEST'}]};
 let created;
 await t.test('crea compra y conserva stock anterior',async()=>{
  const r=await request('/api/purchases',{method:'POST',body});assert.equal(r.status,201,JSON.stringify(r.data));created=r.data;
  assert.equal(Number((await f.query("select cantidad_disponible from lotes where numero_lote='CANCEL-TEST'")).rows[0].cantidad_disponible),4);
 });
 const cancel=(id=created.id,motivo='Sucursal incorrecta')=>request('/api/purchases/'+id+'/cancel',{method:'POST',body:{motivo}});
 await t.test('exige motivo y rechaza otras empresas',async()=>{
  assert.equal((await cancel(created.id,'')).status,400);
  const other=await f.request('/api/purchases/'+created.id+'/cancel',{token:f.tokenB,method:'POST',body:{motivo:'Intento de otra empresa'}});assert.equal(other.status,404);
 });
 await t.test('un usuario con permiso eliminar pero sin rol administrador no puede anular',async()=>{
  const role=(await f.query("select id from roles where nombre='Almacén'")).rows[0].id;
  await f.query('update usuario_sucursal set rol_id=$3 where usuario_id=$1 and sucursal_id=$2',[ids.usuarioA,ids.sucursalA,role]);
  const denied=await cancel();assert.equal(denied.status,403,JSON.stringify(denied.data));
  const admin=(await f.query("select id from roles where nombre='Administrador'")).rows[0].id;
  await f.query('update usuario_sucursal set rol_id=$3 where usuario_id=$1 and sucursal_id=$2',[ids.usuarioA,ids.sucursalA,admin]);
 });
 await t.test('revierte cantidades y valor sin borrar detalles ni precios',async()=>{
  const priceBefore=(await f.query('select * from precios_producto order by id')).rows;
  const r=await cancel();assert.equal(r.status,200,JSON.stringify(r.data));assert(r.data.anulada_at);assert.equal(r.data.motivo_anulacion,'Sucursal incorrecta');
  assert.deepEqual((await f.query('select * from precios_producto order by id')).rows,priceBefore);
  const lot=(await f.query("select * from lotes where numero_lote='CANCEL-TEST'")).rows[0];assert.equal(Number(lot.cantidad_disponible),0);assert.equal(Number(lot.cantidad_inicial),0);
  const balance=(await f.query('select sum(cantidad) qty,sum(cantidad*costo_unitario) value from movimientos_inventario where lote_id=$1',[lot.id])).rows[0];assert.equal(Number(balance.qty),0);assert.equal(Number(balance.value),0);
  assert.equal((await f.query('select count(*)::int n from compra_detalles where compra_id=$1',[created.id])).rows[0].n,1);
  assert.equal((await f.query("select count(*)::int n from auditoria where accion='ANULAR_COMPRA' and entidad_id=$1",[created.id])).rows[0].n,1);
  assert.equal((await cancel()).status,409);
 });
 await t.test('historial de anuladas, detalle, reportes y costos no la cuentan vigente',async()=>{
  const query='?sucursal_id='+ids.sucursalA+'&from=2026-12-01&to=2026-12-31';
  let r=await request('/api/purchases/history'+query);assert.equal(r.status,200,JSON.stringify(r.data));assert.equal(r.data.rows.length,0);assert.equal(Number(r.data.summary.total),0);
  r=await request('/api/purchases/history'+query+'&estado=ANULADAS');assert.equal(r.status,200);assert.equal(r.data.rows[0].id,created.id);assert.equal(Number(r.data.summary.total),0);
  r=await request('/api/reports/purchases/'+created.id+'/detail');assert.equal(r.status,200);assert.equal(r.data.puede_anular,false);assert(r.data.documento.anulada_at);assert.equal(r.data.productos.length,1);
  r=await request('/api/reports/center/purchases?sucursal_id='+ids.sucursalA+'&desde=2026-12-01&hasta=2026-12-31');assert.equal(r.status,200,JSON.stringify(r.data));assert.equal(r.data.rows.length,0);assert.equal(Number(r.data.summary.total),0);
  await assert.rejects(f.query('delete from compras where id=$1',[created.id]),/no se eliminan/i);
  await assert.rejects(f.query('delete from compra_detalles where compra_id=$1',[created.id]),/se conserva/i);
 });
 await t.test('permite registrar nuevamente el mismo documento y bloquea duplicados vigentes',async()=>{
  const r=await request('/api/purchases',{method:'POST',body:{...body,sucursal_id:ids.sucursalA2}});assert.equal(r.status,201,JSON.stringify(r.data));assert.notEqual(r.data.id,created.id);
  const duplicate=await request('/api/purchases',{method:'POST',body});assert.equal(duplicate.status,409);
 });
 await t.test('bloquea ventas posteriores y revierte por completo los intentos fallidos',async()=>{
  const r=await request('/api/purchases',{method:'POST',body:{...body,numero:'0010',items:[{...body.items[0],numero_lote:'USED-TEST'}]}});assert.equal(r.status,201);
  const lot=(await f.query("select * from lotes where numero_lote='USED-TEST'")).rows[0];
  await f.query("insert into movimientos_inventario(empresa_id,sucursal_id,producto_id,lote_id,tipo,cantidad,costo_unitario,created_at) values($1,$2,$3,$4,'VENTA',-1,2,clock_timestamp())",[ids.empresaA,ids.sucursalA,ids.productoA,lot.id]);
  const before=(await f.query('select * from lotes where id=$1',[lot.id])).rows;
  const denied=await cancel(r.data.id);assert.equal(denied.status,409,JSON.stringify(denied.data));assert.match(denied.data.error,/ventas|transferencias|ajustes/i);
  assert.deepEqual((await f.query('select * from lotes where id=$1',[lot.id])).rows,before);
  assert.equal((await f.query('select anulada_at from compras where id=$1',[r.data.id])).rows[0].anulada_at,null);
 });
 await t.test('dos anulaciones simultáneas generan una sola reversión',async()=>{
  const r=await request('/api/purchases',{method:'POST',body:{...body,numero:'0011',items:[{...body.items[0],numero_lote:'DOUBLE-TEST'}]}});assert.equal(r.status,201);
  const responses=await Promise.all([cancel(r.data.id),cancel(r.data.id)]);assert.deepEqual(responses.map(r=>r.status).sort(),[200,409]);
  assert.equal((await f.query("select count(*)::int n from movimientos_inventario where referencia_tipo='ANULACION_COMPRA' and referencia_id=$1",[r.data.id])).rows[0].n,1);
 });
 await t.test('lote compartido conserva la cantidad y el valor de la otra compra',async()=>{
  const purchase=async(numero,cantidad,costo)=>request('/api/purchases',{method:'POST',body:{...body,numero,items:[{...body.items[0],cantidad,costo_unitario:costo,numero_lote:'MERGED-TEST'}]}});
  const first=await purchase('0012',2,3),second=await purchase('0013',3,4);assert.equal(first.status,201);assert.equal(second.status,201);
  assert.equal((await cancel(first.data.id)).status,200);
  const lot=(await f.query("select * from lotes where numero_lote='MERGED-TEST'")).rows[0];assert.equal(Number(lot.cantidad_disponible),3);assert.equal(Number(lot.costo_unitario),4);
  const balance=(await f.query('select sum(cantidad*costo_unitario) value from movimientos_inventario where lote_id=$1',[lot.id])).rows[0];assert.equal(Number(balance.value),12);
 });
});
