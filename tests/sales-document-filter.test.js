import test from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';import ExcelJS from 'exceljs';
import {createFixture,ids} from './helpers/initial-inventory-template-fixture.js';
test('Facturación conserva todos los filtros y separa boletas/facturas de órdenes y cotizaciones',async t=>{
 const f=await createFixture();t.after(()=>f.close());const request=(url,o={})=>f.request(url,{token:f.tokenA,...o});
 const user=randomUUID(),role=(await f.query("select id from roles where nombre='Cajero / Vendedor'")).rows[0].id;
 await f.query("insert into usuarios(id,empresa_id,nombre,usuario,password_hash) values($1,$2,'Otro vendedor','otro','no-login')",[user,ids.empresaA]);await f.query('insert into usuario_sucursal(usuario_id,sucursal_id,rol_id) values($1,$2,$3)',[user,ids.sucursalA,role]);
 const saleIds=[];
 async function sale(type,lines,{date='2026-12-09',branch=ids.sucursalA,seller=ids.usuarioA}={}){
  const total=lines.reduce((n,x)=>n+x[1],0);const s=(await f.query('insert into ventas(empresa_id,sucursal_id,usuario_id,tipo_comprobante,serie,numero,subtotal,total,created_at) values($1,$2,$3,$4,$5,$6,$7,$7,$8) returning id',[ids.empresaA,branch,seller,type,type==='FACTURA'?'FT01':'BT01',String(saleIds.length+1),total,date+'T15:00:00Z'])).rows[0];saleIds.push(s.id);
  for(const [kind,amount]of lines)await f.query(`insert into venta_detalles(venta_id,producto_id,cantidad,precio_unitario,total,importe_neto,factor_unidades,cantidad_base,presentacion_venta,item_detallado) values($1,$2,1,$3,$3,$3,1,1,$4,$5::jsonb)`,[s.id,kind==='PRODUCTO'?ids.productoA:null,amount,kind==='PRODUCTO'?'UNIDAD':'SERVICIO',kind==='PRODUCTO'?null:JSON.stringify({descripcion:'Comisión de prueba',tipo_item:'SERVICIO',unidad:'ZZ',tipo_afectacion_igv:'10'})]);
  return s;
 }
 const boleta=await sale('BOLETA',[['PRODUCTO',3],['SERVICIO',7]]);await sale('FACTURA',[['PRODUCTO',20],['SERVICIO',8]],{seller:user});await sale('ORDEN',[['SERVICIO',6]]);await sale('COTIZACION',[['PRODUCTO',9]]);await sale('03',[['SERVICIO',4]]);await sale('01',[['PRODUCTO',5]]);await sale('BOLETA',[['SERVICIO',2]],{date:'2026-12-08'});await sale('FACTURA',[['SERVICIO',30]],{branch:ids.sucursalA2});
 const url=(doc='TODOS',extra={})=>'/api/reports/center/sales?'+new URLSearchParams({sucursal_id:ids.sucursalA,desde:'2026-12-09',hasta:'2026-12-09',tipo_comprobante:doc,...extra});
 await t.test('día, por documento y producto; Todos mantiene órdenes y cotizaciones',async()=>{
  for(const view of ['documents','products'])for(const [doc,total]of [['TODOS',62],['FACTURACION',47],['BOLETA',14],['FACTURA',33],['ORDEN',6],['COTIZACION',9]]){
   const r=await request(url(doc,{view}));assert.equal(r.status,200,JSON.stringify(r.data));assert.equal(Number(r.data.summary.ventas),total,doc+' '+view);assert.equal(r.data.tipo_comprobante,doc);
  }
  const r=await request(url().replace('&tipo_comprobante=TODOS',''));assert.equal(Number(r.data.summary.ventas),62);
 });
 await t.test('mes y combinación con servicios, productos, vendedor y texto',async()=>{
  for(const view of ['documents','products']){
   let r=await request(url('FACTURACION',{view,desde:'2026-12-01',hasta:'2026-12-31'}));assert.equal(Number(r.data.summary.ventas),49);
   for(const [kind,total]of [['PRODUCTO',28],['SERVICIO',19]]){r=await request(url('FACTURACION',{view,tipo_item:kind}));assert.equal(r.status,200,JSON.stringify(r.data));assert.equal(Number(r.data.summary.ventas),total);}
   r=await request(url('FACTURACION',{view,usuario_id:user}));assert.equal(Number(r.data.summary.ventas),28);
   r=await request(url('FACTURACION',{view,usuario_id:user,tipo_item:'SERVICIO',q:'Comisión'}));assert.equal(Number(r.data.summary.ventas),8);
  }
 });
 await t.test('varias sucursales conservan filtro y aislamiento',async()=>{
  const r=await request(url('FACTURACION',{sucursal_id:'',sucursales:[ids.sucursalA,ids.sucursalA2].join(',')}));assert.equal(r.status,200,JSON.stringify(r.data));assert.equal(Number(r.data.summary.ventas),77);
  assert.equal((await request(url('FACTURACION',{sucursal_id:ids.sucursalB}))).status,403);
  assert.equal((await request(url('BOLETA OR 1=1'))).status,400);
 });
 await t.test('devoluciones restan solo al comprobante filtrado',async()=>{
  const detail=(await f.query('select id from venta_detalles where venta_id=$1 and producto_id is null',[boleta.id])).rows[0];
  const refund=(await f.query("insert into devoluciones_venta(venta_id,empresa_id,sucursal_id,tipo,motivo,metodo_reembolso,monto,usuario_id) values($1,$2,$3,'PARCIAL','Prueba aislada','Efectivo',7,$4) returning id",[boleta.id,ids.empresaA,ids.sucursalA,ids.usuarioA])).rows[0];await f.query('insert into devolucion_venta_detalles(devolucion_id,venta_detalle_id,cantidad,cantidad_base,monto) values($1,$2,1,1,7)',[refund.id,detail.id]);await f.query("update ventas set estado='DEVOLUCION_PARCIAL' where id=$1",[boleta.id]);
  for(const view of ['documents','products']){const r=await request(url('FACTURACION',{view,tipo_item:'SERVICIO'}));assert.equal(Number(r.data.summary.ventas),12);}
 });
 await t.test('paginación, Excel e impresión mantienen el filtro',async()=>{
  const r=await request(url('FACTURA',{view:'products',page_size:'1',page:'2'}));assert.equal(r.status,200);assert.equal(r.data.export_filters.tipo_comprobante,'FACTURA');assert.equal(r.data.rows.length,1);assert(r.data.rows.every(x=>['FACTURA','01'].includes(x.tipo_comprobante)));
  const result=await fetch(f.base+url('FACTURA',{view:'products',export:'xlsx',page_size:'1'}),{headers:{Authorization:'Bearer '+f.tokenA}});assert.equal(result.status,200);const wb=new ExcelJS.Workbook();await wb.xlsx.load(Buffer.from(await result.arrayBuffer()));assert.equal(wb.subject,'Solo facturas');assert.equal(wb.worksheets[0].rowCount,4);
  const html=await request(url('FACTURA',{view:'products',export:'html'}));assert.equal(html.status,200);assert.match(html.data,/Solo facturas/);assert(!html.data.includes('ORDEN'));
 });
 await t.test('vendedor conserva acceso sin costos ni utilidad',async()=>{
  await f.query('update usuario_sucursal set rol_id=$2 where usuario_id=$1',[ids.usuarioA,role]);
  for(const view of ['documents','products']){const r=await request(url('FACTURACION',{view}));assert.equal(r.status,200,JSON.stringify(r.data));assert.equal(Number(r.data.summary.ventas),40);assert(!Object.hasOwn(r.data.summary,'costo'));assert(!Object.hasOwn(r.data.summary,'utilidad'));}
 });
});
