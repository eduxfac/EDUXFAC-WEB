import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import {createFixture,ids} from './helpers/initial-inventory-template-fixture.js';
import {countWorkbook,inventorySummary} from '../server/src/inventory-count.js';

test('Sales search respects corrected cost after a zero purchase; new sale stores corrected lot cost',async t=>{
 const f=await createFixture();t.after(()=>f.close());
 const lot=(await f.query('update lotes set cantidad_inicial=2,cantidad_disponible=2,costo_unitario=0 where producto_id=$1 and sucursal_id=$2 returning id',[ids.productoA,ids.sucursalA])).rows[0].id;
 const purchase=async(cost,date,cancelled=false)=>{
  const id=(await f.query('insert into compras(empresa_id,sucursal_id,fecha,created_at,anulada_at) values($1,$2,$3::date,$3::timestamptz,case when $4 then now() end) returning id',[ids.empresaA,ids.sucursalA,date,cancelled])).rows[0].id;
  await f.query('insert into compra_detalles(compra_id,producto_id,cantidad,costo_unitario,total) values($1,$2,2,$3::numeric,2*$3::numeric)',[id,ids.productoA,cost]);return id;
 };
 await purchase(0,'2026-01-01');
 await f.query("insert into movimientos_inventario(empresa_id,sucursal_id,producto_id,lote_id,tipo,cantidad,costo_unitario,created_at) values($1,$2,$3,$4,'INVENTARIO_INICIAL',2,0,'2026-01-01')",[ids.empresaA,ids.sucursalA,ids.productoA,lot]);
 await f.query("insert into precios_producto(producto_id,sucursal_id,tipo,factor_unidades,precio_venta) values($1,$2,'UNIDAD',1,4)",[ids.productoA,ids.sucursalA]);
 const search=async(branch=ids.sucursalA)=>{
  const r=await f.request('/api/products?sucursal_id='+branch+'&q=P-A&search_scope=ventas&limit=30',{token:f.tokenA});
  assert.equal(r.status,200,JSON.stringify(r.data));return r.data.find(p=>p.id===ids.productoA);
 };
 assert.equal(Number((await search()).costo_compra),0);
 const saved=await f.request('/api/admin/products/'+ids.productoA+'/purchase-cost',{token:f.tokenA,method:'PUT',body:{sucursal_id:ids.sucursalA,lote_id:lot,costo_unitario:'3.05',costo_anterior:'0',stock_anterior:'2',motivo:'Corregir costo omitido en compra'}});
 assert.equal(saved.status,200,JSON.stringify(saved.data));
 const corrected=await search();assert.equal(Number(corrected.costo_compra),3.05);assert.ok(Math.abs(corrected.ganancia_porcentaje-31.1475409836)<0.00001);
 assert.equal(Number((await inventorySummary({query:f.query},ids.empresaA,ids.sucursalA)).valor),6.1);
 const wb=new ExcelJS.Workbook();await wb.xlsx.load(await countWorkbook({query:f.query},ids.empresaA,ids.sucursalA));assert.equal(wb.worksheets[0].getCell('J2').value,3.05);
 assert.equal(Number((await search(ids.sucursalA2)).costo_compra),0,'No cost leaks to another branch');
 const foreign=await f.request('/api/products?sucursal_id='+ids.sucursalA+'&q=P-A',{token:f.tokenB});assert.equal(foreign.status,403);
 const post=(route,body)=>f.request(route,{token:f.tokenA,method:'POST',body:{sucursal_id:ids.sucursalA,...body}});
 const cash=await post('/api/cash/open',{monto_apertura:100});assert.equal(cash.status,201,JSON.stringify(cash.data));
 const sale=await post('/api/sales',{sesion_caja_id:cash.data.id,items:[{producto_id:ids.productoA,cantidad:1,precio_unitario:4,factor_unidades:1,tipo_venta:'UNIDAD'}],pagos:[{metodo:'Efectivo',monto:4}]});
 assert.equal(sale.status,201,JSON.stringify(sale.data));
 const detail=(await f.query('select costo_snapshot from venta_detalles where venta_id=$1',[sale.data.id])).rows[0];assert.equal(Number(detail.costo_snapshot),3.05);
 assert.equal(Number((await search()).costo_compra),3.05,'Selling must not replace the correction');
 await purchase(2.5,'2030-01-01');assert.equal(Number((await search()).costo_compra),2.5,'A later lower purchase replaces corrected reference');
 await purchase(99,'2030-02-01',true);assert.equal(Number((await search()).costo_compra),2.5,'Cancelled purchase does not replace reference');
 await purchase(0,'2030-03-01');assert.equal(Number((await search()).costo_compra),0,'Explicit newest zero remains zero');
 assert.equal(Number((await f.query('select costo_snapshot from venta_detalles where venta_id=$1',[sale.data.id])).rows[0].costo_snapshot),3.05,'Historical sale remains unchanged');
});
