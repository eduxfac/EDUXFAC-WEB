import test from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import {randomUUID} from 'node:crypto';
import {createFixture,ids} from './helpers/isolated-web.js';

test('detalle de compras accesible al lector vendedor; anulación solo administrador',async t=>{
 const f=await createFixture();t.after(()=>f.close());
 const supplier=(await f.query("insert into proveedores(empresa_id,ruc,razon_social) values($1,'20999999998','Proveedor de prueba') returning id",[ids.empresaA])).rows[0].id;
 const body={sucursal_id:ids.sucursalA,proveedor_id:supplier,tipo_documento:'FACTURA',serie:'F001',numero:'101',fecha:'2026-12-09',tipo_compra:'Mercadería',moneda:'PEN',items:[{producto_id:ids.productoA,cantidad:2,costo_unitario:2.35,precio_venta:4,numero_lote:'READ-ONLY'}]};
 const admin=(url,o={})=>f.request(url,{token:f.tokenA,...o});
 const created=await admin('/api/purchases',{method:'POST',body});assert.equal(created.status,201);const purchase=created.data;
 const otherBranch=await admin('/api/purchases',{method:'POST',body:{...body,sucursal_id:ids.sucursalA2,numero:'102'}});assert.equal(otherBranch.status,201);
 const user=randomUUID(),password='FAKE_PURCHASE_READER_123',role=(await f.query("select id from roles where nombre='Cajero / Vendedor'")).rows[0].id;
 await f.query("insert into usuarios(id,empresa_id,nombre,usuario,password_hash) values($1,$2,'Vendedor lector','purchase-reader',$3)",[user,ids.empresaA,await bcrypt.hash(password,4)]);
 await f.query('insert into usuario_sucursal(usuario_id,sucursal_id,rol_id) values($1,$2,$3)',[user,ids.sucursalA,role]);
 // Explicit permissions: only purchasing read, with deletion deliberately
 // granted to prove the administrator restriction cannot be delegated.
 await f.query("insert into usuario_permisos(usuario_id,modulo,puede_ver,puede_eliminar) values($1,'purchases',true,true)",[user]);
 const login=await f.request('/api/auth/login',{method:'POST',body:{empresa_codigo:'EMPRESA-A',usuario:'purchase-reader',password}});assert.equal(login.status,200);
 const seller=(url,o={})=>f.request(url,{token:login.data.token,...o}),detail='/api/reports/purchases/'+purchase.id+'/detail';
 await t.test('consulta desde Compras sin requerir permisos de Reportes ni de costos globales',async()=>{
  const permissions=await seller('/api/auth/permissions');assert.equal(permissions.data.permissions.reports.ver,false);assert.equal(permissions.data.permissions.financialCost.ver,false);
  const r=await seller(detail);assert.equal(r.status,200,JSON.stringify(r.data));assert.equal(r.data.puede_anular,false);assert.equal(r.data.productos.length,1);assert.equal(Number(r.data.productos[0].precio_unitario),2.35);assert.equal(Number(r.data.documento.total),4.7);
 });
 await t.test('reporte completo permite listar, filtrar y abrir detalles sin ampliar acceso financiero',async()=>{
  const url='/api/reports/center/purchases?sucursal_id='+ids.sucursalA+'&desde=2026-12-09&hasta=2026-12-09';
  let r=await seller(url);assert.equal(r.status,200,JSON.stringify(r.data));assert.equal(r.data.rows.length,1);assert.equal(Number(r.data.summary.total),4.7);assert.equal(r.data.rows[0].id,purchase.id);
  const read=await seller('/api/reports/purchases/'+r.data.rows[0].id+'/detail');assert.equal(read.status,200);assert.equal(read.data.puede_anular,false);
  r=await seller(url+'&q=101');assert.equal(r.status,200);assert.equal(r.data.rows.length,1);
  r=await seller(url+'&q=NO-COINCIDE');assert.equal(r.status,200);assert.equal(r.data.rows.length,0);assert.equal(Number(r.data.summary.total),0);
  assert.equal((await seller(url.replace(ids.sucursalA,ids.sucursalA2))).status,403);
  assert.equal((await seller(url.replace(ids.sucursalA,ids.sucursalB))).status,403);
  assert.equal((await seller('/api/reports/center/purchases?desde=2026-12-09&hasta=2026-12-09')).status,403);
  assert.equal((await seller(url.replace('/purchases?','/management?'))).status,403);
  assert.equal((await seller(url.replace('/purchases?','/suppliers?'))).status,403);
 });
 await t.test('no anula aunque tenga eliminar marcado, ni obtiene acceso a otras sucursales o empresas',async()=>{
  const before=(await f.query('select * from lotes order by id')).rows;
  const r=await seller('/api/purchases/'+purchase.id+'/cancel',{method:'POST',body:{motivo:'Intento vendedor de prueba'}});assert.equal(r.status,403,JSON.stringify(r.data));
  assert.deepEqual((await f.query('select * from lotes order by id')).rows,before);
  assert.equal((await seller('/api/reports/purchases/'+otherBranch.data.id+'/detail')).status,403);
  assert.equal((await f.request(detail,{token:f.tokenB})).status,404);
 });
 await t.test('el permiso de consulta sigue siendo revocable',async()=>{
  await f.query("update usuario_permisos set puede_ver=false where usuario_id=$1 and modulo='purchases'",[user]);assert.equal((await seller(detail)).status,403);
  assert.equal((await seller('/api/reports/center/purchases?sucursal_id='+ids.sucursalA+'&desde=2026-12-09&hasta=2026-12-09')).status,403);
  await f.query("update usuario_permisos set puede_ver=true where usuario_id=$1 and modulo='purchases'",[user]);assert.equal((await seller(detail)).status,200);
 });
 await t.test('administrador puede anular; vendedor puede leer la constancia sin anular de nuevo',async()=>{
  assert.equal((await admin(detail)).data.puede_anular,true);
  const r=await admin('/api/purchases/'+purchase.id+'/cancel',{method:'POST',body:{motivo:'Prueba administrador'}});assert.equal(r.status,200,JSON.stringify(r.data));
  const read=await seller(detail);assert.equal(read.status,200);assert(read.data.documento.anulada_at);assert.equal(read.data.documento.motivo_anulacion,'Prueba administrador');assert.equal(read.data.puede_anular,false);
 });
 await t.test('Reportes permite consultar una venta sin otorgar permisos para vender o anular',async()=>{
  await f.query("insert into usuario_permisos(usuario_id,modulo,puede_ver) values($1,'reports',true)",[user]);
  const sale=(await f.query("insert into ventas(empresa_id,sucursal_id,tipo_comprobante,subtotal,total,usuario_id) values($1,$2,'ORDEN',6,6,$3) returning id",[ids.empresaA,ids.sucursalA,ids.usuarioA])).rows[0].id;
  const lot=(await f.query('select id from lotes where producto_id=$1 and sucursal_id=$2 order by id limit 1',[ids.productoA,ids.sucursalA])).rows[0].id;
  await f.query('insert into venta_detalles(venta_id,producto_id,lote_id,cantidad,precio_unitario,costo_snapshot,total) values($1,$2,$3,2,3,1,6)',[sale,ids.productoA,lot]);
  const r=await seller('/api/sales/'+sale+'/receipt?view=detail');assert.equal(r.status,200,JSON.stringify(r.data));assert(!Object.hasOwn(r.data.items[0],'costo_snapshot'));
  assert.equal((await seller('/api/sales/'+sale+'/return',{method:'POST',body:{tipo:'TOTAL',motivo:'Intento vendedor'}})).status,403);
  await f.query("update usuario_permisos set puede_ver=false where usuario_id=$1 and modulo='reports'",[user]);assert.equal((await seller('/api/sales/'+sale+'/receipt?view=detail')).status,403);
 });
});
