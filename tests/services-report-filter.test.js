import test from 'node:test';import assert from 'node:assert/strict';import ExcelJS from 'exceljs';
import {createFixture,ids} from './helpers/initial-inventory-template-fixture.js';
test('filtro de servicios: días, mes, ventas mixtas, devoluciones y exportación',async t=>{
 const f=await createFixture();t.after(()=>f.close());const request=(url,o={})=>f.request(url,{token:f.tokenA,...o});
 await f.query("update productos set nombre='Medicamento prueba' where id=$1",[ids.productoA]);
 const createService=branch=>request('/api/admin/services',{method:'POST',body:{sucursal_id:branch,nombre:'Curación prueba',precio:5,costo_servicio:1,tipo_afectacion_igv:'10'}});
 const service=await createService(ids.sucursalA),other=await createService(ids.sucursalA2);assert.equal(service.status,201);assert.equal(other.status,201);
 async function sale(branch,date,lines){
  const total=lines.reduce((n,i)=>n+i.qty*i.price,0),s=(await f.query("insert into ventas(empresa_id,sucursal_id,tipo_comprobante,numero,subtotal,total,usuario_id,created_at) values($1,$2,'ORDEN',$3,$4,$4,$5,$6) returning id",[ids.empresaA,branch,date+'-'+lines.length,total,ids.usuarioA,date+'T15:00:00Z'])).rows[0];
  const details=[];for(const item of lines)details.push((await f.query('insert into venta_detalles(venta_id,producto_id,cantidad,precio_unitario,costo_snapshot,total,importe_neto,factor_unidades,presentacion_venta,cantidad_base) values($1,$2,$3,$4,1,$5,$5,1,$6,$3) returning id',[s.id,item.id,item.qty,item.price,item.qty*item.price,item.id===ids.productoA?'UNIDAD':'SERVICIO'])).rows[0]);return {...s,details};
 }
 const mixed=await sale(ids.sucursalA,'2026-12-08',[{id:ids.productoA,qty:2,price:3},{id:service.data.id,qty:2,price:5}]);
 await sale(ids.sucursalA,'2026-12-09',[{id:service.data.id,qty:3,price:5}]);
 await sale(ids.sucursalA,'2026-11-30',[{id:service.data.id,qty:1,price:5}]);
 await sale(ids.sucursalA2,'2026-12-09',[{id:other.data.id,qty:10,price:5}]);
 const url=(type,from='2026-12-01',to='2026-12-31',view='documents')=>'/api/reports/center/sales?'+new URLSearchParams({sucursal_id:ids.sucursalA,desde:from,hasta:to,tipo_item:type,view});
 await t.test('documentos: solo servicios suma el servicio de la venta mixta, no toda la factura',async()=>{
  let r=await request(url('SERVICIO','2026-12-08','2026-12-08'));assert.equal(r.status,200,JSON.stringify(r.data));assert.equal(Number(r.data.summary.ventas),10);assert.equal(r.data.rows.length,1);assert.equal(Number(r.data.rows[0].total),10);assert(r.data.details.every(d=>d.tipo_item==='SERVICIO'));
  r=await request(url('PRODUCTO'));assert.equal(r.status,200);assert.equal(Number(r.data.summary.ventas),6);assert(r.data.details.every(d=>d.tipo_item==='PRODUCTO'));
  r=await request(url('TODOS'));assert.equal(r.status,200);assert.equal(Number(r.data.summary.ventas),31);
 });
 await t.test('mes, día, rango vacío y vista por presentación mantienen los mismos totales',async()=>{
  for(const view of ['documents','products']){
   let r=await request(url('SERVICIO',undefined,undefined,view));assert.equal(r.status,200,JSON.stringify(r.data));assert.equal(Number(r.data.summary.ventas),25);assert.equal(r.data.rows.length,2);
   r=await request(url('SERVICIO','2026-12-09','2026-12-09',view));assert.equal(Number(r.data.summary.ventas),15);assert.equal(r.data.rows.length,1);
   r=await request(url('SERVICIO','2026-12-10','2026-12-10',view));assert.equal(r.data.rows.length,0);assert.equal(Number(r.data.summary.ventas),0);
  }
  const r=await request(url('SERVICIO',undefined,undefined,'products')+'&page_size=1&page=2');assert.equal(r.status,200);assert.equal(r.data.pagination.total,2);assert.equal(r.data.rows.length,1);assert(r.data.rows.every(r=>r.tipo_item==='SERVICIO'));assert.equal(r.data.export_filters.tipo_item,'SERVICIO');
 });
 await t.test('tipo inválido y sucursal ajena fallan sin ampliar permisos',async()=>{
  assert.equal((await request(url("SERVICIO' OR 1=1"))).status,400);assert.equal((await request(url('INVALIDO',undefined,undefined,'products'))).status,400);
  assert.equal((await request(url('SERVICIO').replace(ids.sucursalA,ids.sucursalB))).status,403);
 });
 await t.test('devolución parcial resta solo el servicio y conserva los productos',async()=>{
  const refund=(await f.query("insert into devoluciones_venta(venta_id,empresa_id,sucursal_id,tipo,motivo,metodo_reembolso,monto,usuario_id) values($1,$2,$3,'PARCIAL','Prueba filtro','Efectivo',5,$4) returning id",[mixed.id,ids.empresaA,ids.sucursalA,ids.usuarioA])).rows[0];
  await f.query('insert into devolucion_venta_detalles(devolucion_id,venta_detalle_id,cantidad,monto,cantidad_base) values($1,$2,1,5,1)',[refund.id,mixed.details[1].id]);await f.query("update ventas set estado='DEVOLUCION_PARCIAL' where id=$1",[mixed.id]);
  for(const view of ['documents','products']){const r=await request(url('SERVICIO',undefined,undefined,view));assert.equal(r.status,200,JSON.stringify(r.data));assert.equal(Number(r.data.summary.ventas),20);}
  const r=await request(url('PRODUCTO'));assert.equal(Number(r.data.summary.ventas),6);
 });
 await t.test('Excel y versión de impresión exportan únicamente servicios, incluso con paginación',async()=>{
  const response=await fetch(f.base+url('SERVICIO',undefined,undefined,'products')+'&export=xlsx&page_size=1',{headers:{Authorization:'Bearer '+f.tokenA}});assert.equal(response.status,200);
  const book=new ExcelJS.Workbook();await book.xlsx.load(Buffer.from(await response.arrayBuffer()));const sheet=book.worksheets[0];assert.equal(sheet.name,'Servicios vendidos');assert.equal(sheet.rowCount,3);assert.equal(sheet.getCell('D2').value,'SERVICIO');assert.equal(sheet.getCell('D3').value,'SERVICIO');assert.equal(Number(sheet.getCell('H2').value)+Number(sheet.getCell('H3').value),20);
  const html=await request(url('SERVICIO',undefined,undefined,'products')+'&export=html');assert.equal(html.status,200);assert.match(html.data,/Servicios vendidos/);assert(!html.data.includes('Medicamento prueba'));
 });
 await t.test('usa el importe neto guardado cuando el servicio tiene descuento',async()=>{
  const s=await sale(ids.sucursalA,'2026-12-10',[{id:service.data.id,qty:1,price:5}]);await f.query('update ventas set descuento=0.5,total=4.5 where id=$1',[s.id]);await f.query('update venta_detalles set importe_neto=4.5 where venta_id=$1',[s.id]);
  for(const view of ['documents','products']){const r=await request(url('SERVICIO','2026-12-10','2026-12-10',view));assert.equal(r.status,200);assert.equal(Number(r.data.summary.ventas),4.5);}
 });
 await t.test('vendedor consulta servicios sin recibir costos ni ganancias',async()=>{
  const role=(await f.query("select id from roles where nombre='Cajero / Vendedor'")).rows[0].id;await f.query('update usuario_sucursal set rol_id=$2 where usuario_id=$1',[ids.usuarioA,role]);
  for(const view of ['documents','products']){const r=await request(url('SERVICIO','2026-12-09','2026-12-09',view));assert.equal(r.status,200,JSON.stringify(r.data));assert.equal(Number(r.data.summary.ventas),15);assert(!Object.hasOwn(r.data.summary,'costo'));assert(!Object.hasOwn(r.data.summary,'utilidad'));}
 });
});
