import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import {countWorkbook,inventorySummary} from '../server/src/inventory-count.js';
import {createFixture,ids} from './helpers/initial-inventory-template-fixture.js';

test('Physical count uses latest recorded unit cost for all units, read-only',async t=>{
 const f=await createFixture();t.after(()=>f.close());
 const lot=(await f.query('update lotes set costo_unitario=14 where producto_id=$1 and sucursal_id=$2 returning id',[ids.productoA,ids.sucursalA])).rows[0].id;
 const manual=(await f.query("insert into lotes(producto_id,sucursal_id,numero_lote,cantidad_inicial,cantidad_disponible,costo_unitario) values($1,$2,'AJUSTE-MANUAL',10,10,0) returning id",[ids.productoA,ids.sucursalA])).rows[0].id;
 const movement=(cost,date,type='INVENTARIO_INICIAL',target=lot,branch=ids.sucursalA)=>f.query('insert into movimientos_inventario(empresa_id,sucursal_id,producto_id,lote_id,tipo,cantidad,costo_unitario,created_at) values($1,$2,$3,$4,$5,1,$6,$7)',[ids.empresaA,branch,ids.productoA,target,type,cost,date]);
 async function row(){const wb=new ExcelJS.Workbook();await wb.xlsx.load(await countWorkbook({query:f.query},ids.empresaA,ids.sucursalA));const ws=wb.worksheets[0];for(let r=2;r<=ws.rowCount;r++)if(ws.getCell('A'+r).value==='P-A')return {wb,ws,r,cost:ws.getCell('J'+r).value};throw Error('Missing product');}
 const snapshot=async()=>{
  const out={};for(const table of ['lotes','movimientos_inventario','compra_detalles','compras','precios_producto','ventas','venta_detalles','auditoria'])out[table]=(await f.query('select * from '+table+' order by 1')).rows;
  return out;
 };
 await t.test('14 then 15 then 12 chooses 12 and zero-cost manual units do not block it',async()=>{
  await movement(14,'2026-01-01');await movement(15,'2026-02-01');await movement(12,'2026-03-01');
  await movement(0,'2026-04-01','AJUSTE',manual);await movement(99,'2026-04-02','DEVOLUCION_VENTA');
  const before=await snapshot(),x=await row();assert.equal(x.cost,12);assert.equal(x.ws.getCell('D'+x.r).value,20);
  assert.equal(Number((await inventorySummary({query:f.query},ids.empresaA,ids.sucursalA)).valor),240);
  x.ws.getCell('E'+x.r).value=20;assert.equal(x.ws.getCell('L'+x.r).value.formula,'IF(OR(E'+x.r+'="",NOT(ISNUMBER(J'+x.r+'))),"",ROUND(E'+x.r+'*J'+x.r+',2))');
  assert.deepEqual(await snapshot(),before);
 });
 await t.test('zero stock retains the same last cost',async()=>{
  await f.query('update lotes set cantidad_disponible=0 where producto_id=$1 and sucursal_id=$2',[ids.productoA,ids.sucursalA]);
  assert.equal((await row()).cost,12);
  assert.equal(Number((await inventorySummary({query:f.query},ids.empresaA,ids.sucursalA)).valor),0);
  await f.query('update lotes set cantidad_disponible=10 where producto_id=$1 and sucursal_id=$2',[ids.productoA,ids.sucursalA]);
 });
 await t.test('cost from another branch and company never replaces the selected branch',async()=>{
  const other=(await f.query("insert into lotes(producto_id,sucursal_id,numero_lote,cantidad_inicial,cantidad_disponible,costo_unitario) values($1,$2,'OTHER',10,10,999) returning id",[ids.productoA,ids.sucursalA2])).rows[0].id;
  await movement(999,'2026-12-01','INVENTARIO_INICIAL',other,ids.sucursalA2);
  await f.query('update lotes set costo_unitario=1000 where producto_id=$1',[ids.productoB]);
  assert.equal((await row()).cost,12);
 });
 await t.test('explicit correction is the newest registered cost, even when lower',async()=>{
  await movement(8,'2026-05-01','REVALORIZACION_COSTO');assert.equal((await row()).cost,8);
  assert.equal(Number((await inventorySummary({query:f.query},ids.empresaA,ids.sucursalA)).valor),160);
 });
 await t.test('latest active purchase applies and cancelled purchase/movement do not replace it',async()=>{
  const purchase=(await f.query('insert into compras(empresa_id,sucursal_id,fecha,created_at) values($1,$2,$3::date,$3::date::timestamptz) returning id',[ids.empresaA,ids.sucursalA,'2026-06-01'])).rows[0].id;
  await f.query('insert into compra_detalles(compra_id,producto_id,cantidad,costo_unitario,total) values($1,$2,10,7,70)',[purchase,ids.productoA]);
  assert.equal((await row()).cost,7);
  assert.equal(Number((await inventorySummary({query:f.query},ids.empresaA,ids.sucursalA)).valor),140);
  const cancelled=(await f.query('insert into compras(empresa_id,sucursal_id,fecha,created_at,anulada_at) values($1,$2,$3::date,$3::date::timestamptz,$4) returning id',[ids.empresaA,ids.sucursalA,'2026-07-01','2026-08-01'])).rows[0].id;
  await f.query('insert into compra_detalles(compra_id,producto_id,cantidad,costo_unitario,total) values($1,$2,10,100,1000)',[cancelled,ids.productoA]);
  await f.query("insert into movimientos_inventario(empresa_id,sucursal_id,producto_id,lote_id,tipo,cantidad,costo_unitario,referencia_tipo,referencia_id,created_at) values($1,$2,$3,$4,'COMPRA',10,100,'COMPRA',$5,'2026-07-01')",[ids.empresaA,ids.sucursalA,ids.productoA,lot,cancelled]);
  assert.equal((await row()).cost,7);
 });
 await t.test('legitimate latest zero purchase cost is preserved',async()=>{
  const free=(await f.query('insert into compras(empresa_id,sucursal_id,fecha,created_at) values($1,$2,$3::date,$3::date::timestamptz) returning id',[ids.empresaA,ids.sucursalA,'2026-09-01'])).rows[0].id;
  await f.query('insert into compra_detalles(compra_id,producto_id,cantidad,costo_unitario,total) values($1,$2,1,0,0)',[free,ids.productoA]);
  assert.equal((await row()).cost,0);
  const summary=await inventorySummary({query:f.query},ids.empresaA,ids.sucursalA);
  assert.equal(Number(summary.valor),0);assert.equal(summary.productos_sin_costo,0);
 });
});

test('Screen rounds each product to cents like the Excel and identifies missing costs',async t=>{
 const f=await createFixture();t.after(()=>f.close());
 let summary=await inventorySummary({query:f.query},ids.empresaA,ids.sucursalA);
 assert.equal(summary.productos_sin_costo,1);assert.equal(Number(summary.valor),0);
 await f.query('update lotes set cantidad_disponible=1,costo_unitario=0.005 where producto_id=$1 and sucursal_id=$2',[ids.productoA,ids.sucursalA]);
 const p=(await f.query("insert into productos(empresa_id,codigo_interno,nombre) values($1,'CENT','Cents test') returning id",[ids.empresaA])).rows[0].id;
 await f.query("insert into producto_sucursal(producto_id,sucursal_id,origen) values($1,$2,'operacion')",[p,ids.sucursalA]);
 await f.query("insert into lotes(producto_id,sucursal_id,numero_lote,cantidad_inicial,cantidad_disponible,costo_unitario) values($1,$2,'REAL',1,1,0.005)",[p,ids.sucursalA]);
 summary=await inventorySummary({query:f.query},ids.empresaA,ids.sucursalA);
 assert.equal(Number(summary.valor),0.02);assert.equal(summary.productos_sin_costo,0);
 const wb=new ExcelJS.Workbook();await wb.xlsx.load(await countWorkbook({query:f.query},ids.empresaA,ids.sucursalA));
 const ws=wb.worksheets[0];for(let r=2;r<ws.rowCount;r++){assert.equal(ws.getCell('D'+r).value,1);assert.equal(ws.getCell('J'+r).value,0.005);}
});
