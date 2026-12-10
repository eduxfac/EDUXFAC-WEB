import test from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';import {readFile} from 'node:fs/promises';
const {createFixture,ids}=await import(process.env.EDUXFAC_ITEMS_NATIVE==='yes'?'./helpers/catalog-native-fixture.js':'./helpers/initial-inventory-template-fixture.js');
import {enqueueSaleCpe} from '../server/src/sunat-api.js';
test('Ítems detallados: venta mixta, historial, impuestos, permisos y devoluciones sin catálogo ni stock',async t=>{
 const f=await createFixture();t.after(()=>f.close());const request=(url,options={})=>f.request(url,{token:f.tokenA,...options});
 await f.db.exec(await readFile(new URL('../database/migrations/010_checkout_idempotencia.sql',import.meta.url),'utf8'));
 await f.query("update productos set unidad_medida='UNIDAD',tipo_afectacion_igv='10' where id=$1",[ids.productoA]);await f.query('update lotes set costo_unitario=1 where producto_id=$1',[ids.productoA]);
 const counts=async()=> (await f.query('select (select count(*) from productos)::int products,(select count(*) from producto_sucursal)::int catalogs,(select count(*) from lotes)::int lots')).rows[0],before=await counts();
 const cash=(await request('/api/cash/open',{method:'POST',body:{sucursal_id:ids.sucursalA,monto_apertura:0}})).data;
 const manual=(descripcion,tipo_item,unidad,tax,qty,price)=>({item_detallado:{descripcion,tipo_item,unidad,tipo_afectacion_igv:tax},cantidad:qty,precio_unitario:price});
 const lines=[{producto_id:ids.productoA,cantidad:1,precio_unitario:3,tipo_venta:'UNIDAD'},manual('Producto ocasional','PRODUCTO','NIU','10',3,35),manual('Comisión agente','SERVICIO','ZZ','30',1,16.23),manual('Venta por peso','PRODUCTO','KGM','20',0.5,10)];
 const body={command_id:randomUUID(),sucursal_id:ids.sucursalA,sesion_caja_id:cash.id,tipo_comprobante:'ORDEN',items:lines,pagos:[{metodo:'Efectivo',monto:129.23}]};let sale;
 await t.test('guarda conceptos independientes y repite el checkout sin duplicar',async()=>{
  const r=await request('/api/sales',{method:'POST',body});assert.equal(r.status,201,JSON.stringify(r.data));sale=r.data;
  const replay=await request('/api/sales',{method:'POST',body});assert.equal(replay.status,201);assert.equal(replay.data.id,sale.id);assert.deepEqual(await counts(),before);
  const rows=(await f.query('select * from venta_detalles where venta_id=$1',[sale.id])).rows;assert.equal(rows.length,4);assert.equal(rows.filter(r=>r.producto_id===null&&r.lote_id===null&&r.item_detallado).length,3);
  assert.equal((await f.query("select count(*)::int n from movimientos_inventario where referencia_id=$1 and tipo='VENTA'",[sale.id])).rows[0].n,1);
 });
 await t.test('revisa e imprime la descripción y busca por el concepto manual en reportes',async()=>{
  for(const view of ['detail','print']){const r=await request('/api/sales/'+sale.id+'/receipt?view='+view);assert.equal(r.status,200,JSON.stringify(r.data));assert.match(JSON.stringify(r.data),/Comisión agente/);assert.match(JSON.stringify(r.data),/Producto ocasional/);}
  const date=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Lima'}).format(new Date());
  for(const view of ['documents','products'])for(const [tipo,total]of [['TODOS',129.23],['PRODUCTO',113],['SERVICIO',16.23]]){
   const r=await request('/api/reports/center/sales?'+new URLSearchParams({sucursal_id:ids.sucursalA,desde:date,hasta:date,view,tipo_item:tipo}));assert.equal(r.status,200,JSON.stringify(r.data));assert.equal(Number(r.data.summary.ventas),total);
  }
  const r=await request('/api/reports/center/sales?'+new URLSearchParams({sucursal_id:ids.sucursalA,desde:date,hasta:date,q:'Comisión agente'}));assert.equal(r.status,200);assert.equal(r.data.rows.length,1);
 });
 await t.test('prepara boleta y factura con descripción, cantidad, unidad e IGV de cada línea',async()=>{
  for(const file of ['008_sunat_cpe.sql','012_sunat_comprobantes_sucursal.sql'])await f.db.exec(await readFile(new URL('../database/migrations/'+file,import.meta.url),'utf8'));
  await f.query("insert into sunat_sucursales(empresa_id,sucursal_id,habilitado,ambiente,serie_factura,serie_boleta,fiscal_json) values($1,$2,true,'beta','FT01','BT01','{}')",[ids.empresaA,ids.sucursalA]);
  const client=(await f.query("insert into clientes(empresa_id,tipo_doc,nro_doc,nombres) values($1,'RUC','20111111111','Cliente prueba') returning id",[ids.empresaA])).rows[0];
  const saved=process.env.CPE_API_URL;process.env.CPE_API_URL='http://unused.test';process.env.CPE_TEST_ALLOW='yes';
  try{for(const type of ['BOLETA','FACTURA']){
   await f.query('delete from sunat_outbox where venta_id=$1',[sale.id]);await f.query('update ventas set tipo_comprobante=$2,cliente_id=$3 where id=$1',[sale.id,type,client.id]);await enqueueSaleCpe({query:f.query},ids.empresaA,sale.id);
   const payload=(await f.query('select payload_json from sunat_outbox where venta_id=$1',[sale.id])).rows[0].payload_json;assert.equal(payload.items.length,4);const item=payload.items.find(i=>i.description==='Comisión agente');assert.equal(item.unit,'ZZ');assert.equal(item.tax_code,'30');const peso=payload.items.find(i=>i.description==='Venta por peso');assert.equal(peso.unit,'KGM');assert.equal(Number(peso.quantity),0.5);assert.equal(peso.tax_code,'20');assert.equal(payload.items.find(i=>i.description==='Producto ocasional').tax_code,'10');
   assert(payload.items.every(i=>i.code.length>0&&i.code.length<=30),'Código UBL de máximo 30 caracteres');assert.equal(payload.items.find(i=>i.description==='Comisión agente').code.length,27);assert.equal(payload.items.find(i=>i.description==='Producto ocasional').code.length,27);
  }}finally{if(saved===undefined)delete process.env.CPE_API_URL;else process.env.CPE_API_URL=saved;delete process.env.CPE_TEST_ALLOW;await f.query('delete from sunat_outbox where venta_id=$1',[sale.id]);await f.query("update ventas set tipo_comprobante='ORDEN' where id=$1",[sale.id]);}
 });
 await t.test('rechaza mezcla de identificadores, impuestos inválidos y cantidades incorrectas sin guardar ventas',async()=>{
  for(const change of [{producto_id:ids.productoA},{factor_unidades:2},{cantidad:0},{cantidad:0.0001},{precio_unitario:1.123},{item_detallado:{...lines[1].item_detallado,descripcion:''}},{item_detallado:{...lines[1].item_detallado,tipo_afectacion_igv:'40'}}]){
   const r=await request('/api/sales',{method:'POST',body:{...body,command_id:randomUUID(),items:[{...lines[1],...change}]}});assert.equal(r.status,400,JSON.stringify(r.data));
  }
  const r=await f.request('/api/sales/'+sale.id+'/receipt',{token:f.tokenB});assert.equal(r.status,404);
  assert.deepEqual(await counts(),before);
 });
 await t.test('anula y devuelve el dinero sin inventar stock para ítems detallados',async()=>{
  const r=await request('/api/sales/'+sale.id+'/return',{method:'POST',body:{tipo:'TOTAL',motivo:'Prueba aislada',metodo_reembolso:'Efectivo'}});assert.equal(r.status,201,JSON.stringify(r.data));assert.equal(Number(r.data.monto),129.23);
  assert.deepEqual(await counts(),before);assert.equal(Number((await f.query('select cantidad_disponible from lotes where producto_id=$1',[ids.productoA])).rows[0].cantidad_disponible),10);
  const d=await request('/api/reports/cancellations/'+r.data.id+'/detail');assert.equal(d.status,200,JSON.stringify(d.data));assert.match(JSON.stringify(d.data),/Comisión agente/);
 });
});
