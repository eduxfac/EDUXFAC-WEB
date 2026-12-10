import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import bcrypt from 'bcryptjs';
const {createFixture,ids}=await import(process.env.EDUXFAC_SERVICES_NATIVE==='yes'?'./helpers/catalog-native-fixture.js':'./helpers/initial-inventory-template-fixture.js');

test('Servicios: catálogo, aislamiento, cobro mixto, historial y ausencia de inventario',async t=>{
 const f=await createFixture();t.after(()=>f.close());let service,sale,cash;
 await f.db.exec(await readFile(new URL('../database/migrations/010_checkout_idempotencia.sql',import.meta.url),'utf8'));
 const request=(route,options={})=>f.request(route,{token:f.tokenA,...options});
 const data={sucursal_id:ids.sucursalA,nombre:'Curación',precio:5,costo_servicio:0,tipo_afectacion_igv:'10'};
 await t.test('crea, busca y modifica un servicio sin lotes',async()=>{
  let r=await request('/api/admin/services',{method:'POST',body:data});assert.equal(r.status,201,JSON.stringify(r.data));service=r.data;
  assert.equal(service.tipo_item,'SERVICIO');assert.equal(service.unidad_medida,'SERVICIO');assert.equal(Number(service.precio),5);
  r=await request('/api/admin/services/'+service.id,{method:'PUT',body:{...data,nombre:'Curación simple',precio:6,costo_servicio:1.25}});assert.equal(r.status,200,JSON.stringify(r.data));
  assert.equal(Number(r.data.precio),6);assert.equal(Number(r.data.costo_servicio),1.25);
  const found=await request('/api/services?sucursal_id='+ids.sucursalA+'&q=Curación');assert.equal(found.status,200);assert.equal(found.data.length,1);
  for(const table of ['lotes','movimientos_inventario','compra_detalles'])assert.equal((await f.query(`select count(*)::int n from ${table} where producto_id=$1`,[service.id])).rows[0].n,0);
 });
 await t.test('no aparece en productos, compras, inventario ni alertas',async()=>{
  for(const route of ['/api/products','/api/purchases/products','/api/admin/products']){
   const r=await request(route+'?sucursal_id='+ids.sucursalA+'&q=Curación');assert.equal(r.status,200,JSON.stringify(r.data));assert.equal((r.data.items||r.data).length,0);
  }
  const r=await request('/api/reports/center/inventory?sucursal_id='+ids.sucursalA);assert.equal(r.status,200,JSON.stringify(r.data));assert(!r.data.rows.some(x=>x.id===service.id));
  const alerts=await request('/api/inventory/alerts?sucursal_id='+ids.sucursalA);assert.equal(alerts.status,200);assert(!JSON.stringify(alerts.data).includes(service.id));
 });
 await t.test('rechaza acceso de otra empresa, otra sucursal y valores inválidos',async()=>{
  let r=await f.request('/api/admin/services/'+service.id,{token:f.tokenB,method:'PUT',body:{...data,sucursal_id:ids.sucursalB}});assert.equal(r.status,404);
  r=await request('/api/admin/services/'+service.id,{method:'PUT',body:{...data,sucursal_id:ids.sucursalA2}});assert.equal(r.status,404);
  r=await request('/api/services?sucursal_id='+ids.sucursalB);assert.equal(r.status,403);
  for(const change of [{precio:-1},{precio:1.123},{costo_servicio:-1},{nombre:''},{tipo_afectacion_igv:null}]){
   r=await request('/api/admin/services',{method:'POST',body:{...data,...change}});assert.equal(r.status,400,JSON.stringify(change));
  }
  r=await request('/api/admin/services',{method:'POST',body:{...data,nombre:'Curación simple'}});assert.equal(r.status,409);
  await assert.rejects(f.query("insert into lotes(producto_id,sucursal_id,numero_lote,cantidad_inicial,cantidad_disponible) values($1,$2,'SERVICIO',1,1)",[service.id,ids.sucursalA]),/servicios no manejan stock/i);
  await assert.rejects(f.query("update productos set tipo_item='PRODUCTO' where id=$1",[service.id]),/convertir/i);
 });
 await t.test('cobra productos y servicios juntos sin alterar stock del servicio',async()=>{
  await f.query("update productos set unidad_medida='UNIDAD',tipo_afectacion_igv='10' where id=$1",[ids.productoA]);
  await f.query('update lotes set costo_unitario=1 where producto_id=$1',[ids.productoA]);
  cash=await request('/api/cash/open',{method:'POST',body:{sucursal_id:ids.sucursalA,monto_apertura:0}});assert.equal(cash.status,201,JSON.stringify(cash.data));cash=cash.data;
  const body={sucursal_id:ids.sucursalA,sesion_caja_id:cash.id,tipo_comprobante:'ORDEN',command_id:randomUUID(),items:[{producto_id:ids.productoA,cantidad:2,precio_unitario:3,tipo_venta:'UNIDAD'},{producto_id:service.id,cantidad:1,precio_unitario:6,tipo_venta:'SERVICIO'}],pagos:[{metodo:'Efectivo',monto:12}]};
  const r=await request('/api/sales',{method:'POST',body});assert.equal(r.status,201,JSON.stringify(r.data));sale=r.data;assert.equal(Number(sale.total),12);
  const replay=await request('/api/sales',{method:'POST',body});assert.equal(replay.status,201);assert.equal(replay.data.id,sale.id);
  const detail=(await f.query('select * from venta_detalles where venta_id=$1 and producto_id=$2',[sale.id,service.id])).rows[0];assert.equal(detail.lote_id,null);assert.equal(Number(detail.costo_snapshot),1.25);assert.equal(detail.presentacion_venta,'SERVICIO');
  assert.equal(Number((await f.query('select cantidad_disponible from lotes where producto_id=$1',[ids.productoA])).rows[0].cantidad_disponible),8);
  assert.equal((await f.query('select count(*)::int n from movimientos_inventario where producto_id=$1',[service.id])).rows[0].n,0);
  const receipt=await request('/api/sales/'+sale.id+'/receipt?view=detail');assert.equal(receipt.status,200);assert(JSON.stringify(receipt.data).includes('Curación simple'));
 });
 await t.test('reporta ventas de servicios separadas y conserva el costo vendido después de editar',async()=>{
  const date=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Lima'}).format(new Date());
  const r=await request('/api/reports/center/sales?sucursal_id='+ids.sucursalA+'&desde='+date+'&hasta='+date+'&view=products');assert.equal(r.status,200,JSON.stringify(r.data));
  assert.equal(Number(r.data.summary.ventas_servicios),6);assert.equal(Number(r.data.summary.ventas_productos),6);assert(r.data.rows.some(p=>p.tipo_item==='SERVICIO'));
  const edit=await request('/api/admin/services/'+service.id,{method:'PUT',body:{...data,nombre:'Curación simple',precio:6,costo_servicio:2}});assert.equal(edit.status,200);
  assert.equal(Number((await f.query('select costo_snapshot from venta_detalles where venta_id=$1 and producto_id=$2',[sale.id,service.id])).rows[0].costo_snapshot),1.25);
 });
 await t.test('prepara el comprobante con unidad ZZ para servicios y NIU para bienes, sin emitir documentos reales',async()=>{
  for(const file of ['008_sunat_cpe.sql','012_sunat_comprobantes_sucursal.sql'])await f.db.exec(await readFile(new URL('../database/migrations/'+file,import.meta.url),'utf8'));
  await f.query("insert into sunat_sucursales(empresa_id,sucursal_id,ambiente,habilitado,fiscal_json) values($1,$2,'beta',true,'{}')",[ids.empresaA,ids.sucursalA]);
  const old={CPE_API_URL:process.env.CPE_API_URL,CPE_TEST_ALLOW:process.env.CPE_TEST_ALLOW};
  try{
   process.env.CPE_API_URL='http://127.0.0.1:1';process.env.CPE_TEST_ALLOW='yes';
   await f.query("update ventas set tipo_comprobante='BOLETA' where id=$1",[sale.id]);
   const {enqueueSaleCpe}=await import('../server/src/sunat-api.js');await enqueueSaleCpe({query:f.query},ids.empresaA,sale.id);
   const payload=(await f.query('select payload_json from sunat_outbox where venta_id=$1',[sale.id])).rows[0].payload_json;
   assert.equal(payload.items.find(i=>i.code===service.codigo_interno).unit,'ZZ');assert.equal(payload.items.find(i=>i.code==='P-A').unit,'NIU');assert.equal(payload.total,'12.00');
  }finally{
   for(const[key,value]of Object.entries(old)){if(value===undefined)delete process.env[key];else process.env[key]=value}
   await f.query("update ventas set tipo_comprobante='ORDEN' where id=$1",[sale.id]);
  }
 });
 await t.test('vende solo servicios con costo cero y rechaza cantidades fraccionadas o servicios desactivados',async()=>{
  const zero=await request('/api/admin/services',{method:'POST',body:{...data,nombre:'Presión',precio:3}});assert.equal(zero.status,201);
  const body={sucursal_id:ids.sucursalA,sesion_caja_id:cash.id,tipo_comprobante:'ORDEN',items:[{producto_id:zero.data.id,cantidad:2,precio_unitario:3,tipo_venta:'SERVICIO'}],pagos:[{metodo:'Efectivo',monto:6}]};
  let r=await request('/api/sales',{method:'POST',body});assert.equal(r.status,201,JSON.stringify(r.data));
  r=await request('/api/sales',{method:'POST',body:{...body,items:[{...body.items[0],cantidad:1.5}],pagos:[{metodo:'Efectivo',monto:4.5}]}});assert.equal(r.status,400);
  r=await request('/api/admin/services/'+zero.data.id+'/status',{method:'PUT',body:{sucursal_id:ids.sucursalA,activo:false}});assert.equal(r.status,200);
  r=await request('/api/sales',{method:'POST',body});assert.equal(r.status,400);
  const active=await request('/api/services?sucursal_id='+ids.sucursalA);assert(!active.data.some(x=>x.id===zero.data.id));
 });
 await t.test('anula y reembolsa la venta mixta sin fabricar inventario del servicio',async()=>{
  const r=await request('/api/sales/'+sale.id+'/return',{method:'POST',body:{tipo:'TOTAL',motivo:'Prueba de anulación',metodo_reembolso:'Efectivo',sesion_reembolso_id:cash.id}});assert.equal(r.status,201,JSON.stringify(r.data));assert.equal(Number(r.data.monto),12);
  assert.equal(Number((await f.query('select cantidad_disponible from lotes where producto_id=$1',[ids.productoA])).rows[0].cantidad_disponible),10);
  for(const table of ['lotes','movimientos_inventario'])assert.equal((await f.query(`select count(*)::int n from ${table} where producto_id=$1`,[service.id])).rows[0].n,0);
 });
 await t.test('un vendedor puede consultar servicios pero no administrarlos ni leer costos',async()=>{
  const user=randomUUID(),hash=await bcrypt.hash('FAKE_SERVICES_TEST_ONLY',4),role=(await f.query("select id from roles where nombre='Cajero / Vendedor'")).rows[0].id;
  await f.query("insert into usuarios(id,empresa_id,nombre,usuario,password_hash) values($1,$2,'Vendedor prueba','services-test',$3)",[user,ids.empresaA,hash]);
  await f.query('insert into usuario_sucursal(usuario_id,sucursal_id,rol_id) values($1,$2,$3)',[user,ids.sucursalA,role]);
  const login=await f.request('/api/auth/login',{method:'POST',body:{empresa_codigo:'EMPRESA-A',usuario:'services-test',password:'FAKE_SERVICES_TEST_ONLY'}});assert.equal(login.status,200);
  const token=login.data.token;let r=await f.request('/api/services?sucursal_id='+ids.sucursalA,{token});assert.equal(r.status,200);assert(!Object.hasOwn(r.data[0],'costo_servicio'));
  r=await f.request('/api/admin/services',{token,method:'POST',body:data});assert.equal(r.status,403);
 });
 await t.test('dos cajas venden los mismos conceptos sin bloquearse al mezclar el orden de los ítems',async()=>{
  const items=[{producto_id:ids.productoA,cantidad:1,precio_unitario:3,tipo_venta:'UNIDAD'},{producto_id:service.id,cantidad:1,precio_unitario:6,tipo_venta:'SERVICIO'}];
  const body={sucursal_id:ids.sucursalA,sesion_caja_id:cash.id,tipo_comprobante:'ORDEN',pagos:[{metodo:'Efectivo',monto:9}]};
  const results=await Promise.all([items,[...items].reverse()].map(lines=>request('/api/sales',{method:'POST',body:{...body,command_id:randomUUID(),items:lines}})));
  for(const r of results)assert.equal(r.status,201,JSON.stringify(r.data));
  assert.notEqual(results[0].data.id,results[1].data.id);
  assert.equal((await f.query('select count(*)::int n from movimientos_inventario where producto_id=$1',[service.id])).rows[0].n,0);
 });
});
