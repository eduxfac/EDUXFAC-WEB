import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {parseInitialWorkbook,initialSummary,INITIAL_COLUMNS} from '../server/src/initial-inventory.js';
import {createFixture,ids} from './helpers/initial-inventory-template-fixture.js';
async function parse(cost,stock=1,price=2){const w=new ExcelJS.Workbook(),s=w.addWorksheet('Inventario inicial');s.addRow(INITIAL_COLUMNS.map(c=>c[1]));s.addRow(['PRECISION','','Prueba precisión','','','','UNIDAD','','',stock,0,cost,price,'L1','2028-01-01','10']);return parseInitialWorkbook(Buffer.from(await w.xlsx.writeBuffer()).toString('base64'));}
test('importación conserva hasta ocho decimales y mantiene venta en dos',async()=>{
 for(const cost of [1.20333333,2.077837,0.00000001,1.094444,999999999]){const p=await parse(cost);assert.equal(initialSummary(p).errores,0,JSON.stringify(p.rows));assert.equal(p.rows[0].costo,cost);}
 assert.equal(initialSummary(await parse('1.123456789')).errores,1);
 assert.equal(initialSummary(await parse('-1')).errores,1);
 assert.equal(initialSummary(await parse('',1)).errores,1);
 assert.equal(initialSummary(await parse(1,1,2.123)).errores,1);
});
test('valorización suma con escala ocho antes de redondear total a centavos',async()=>{
 assert.equal(initialSummary(await parse(0.00000001,1000000)).valor_total,0.01);
 assert.equal(initialSummary(await parse(1.20333333,3)).valor_total,3.61);
 assert.equal(initialSummary(await parse(0.00499999)).valor_total,0);
 assert.equal(initialSummary(await parse(0.005)).valor_total,0.01);
 assert.equal(initialSummary(await parse(999999999,1000)).valor_total,999999999000);
});
test('migración idempotente amplía compras, órdenes y transferencias sin cambiar importes',async()=>{
 const db=await PGlite.create('memory://');try{
 await db.exec('CREATE TABLE compra_detalles(costo_unitario numeric(14,4), total numeric(14,2));CREATE TABLE orden_compra_detalles(costo_referencia numeric(14,4));CREATE TABLE transferencia_detalles(costo_unitario numeric(14,4));INSERT INTO compra_detalles VALUES(1234567890.1234,12.34)');
 const sql=await readFile(new URL('../database/migrations/018_costos_ocho_decimales.sql',import.meta.url),'utf8');await db.exec(sql);await db.exec(sql);
 await db.query('INSERT INTO compra_detalles VALUES($1,$2)',['1.20333333','3.61']);
 const values=(await db.query('SELECT costo_unitario::text cost,total::text total FROM compra_detalles ORDER BY costo_unitario')).rows;
 assert.deepEqual(values,[{cost:'1.20333333',total:'3.61'},{cost:'1234567890.12340000',total:'12.34'}]);
 for(const table of ['orden_compra_detalles','transferencia_detalles']){const col=table==='orden_compra_detalles'?'costo_referencia':'costo_unitario';await db.query(`INSERT INTO ${table} VALUES($1)`,['2.07783711']);assert.equal((await db.query(`SELECT ${col}::text v FROM ${table}`)).rows[0].v,'2.07783711');}
 }finally{await db.close();}
});
test('API conserva ocho decimales en importación, lotes, movimientos y buscador',async t=>{
 const f=await createFixture();t.after(()=>f.close());
 const w=new ExcelJS.Workbook(),s=w.addWorksheet('Inventario inicial');s.addRow(INITIAL_COLUMNS.map(c=>c[1]));s.addRow(['COST8','','Costo ocho','','','','UNIDAD','','',3,0,1.20333333,2,'C8','2028-01-01','10']);
 const file_base64=Buffer.from(await w.xlsx.writeBuffer()).toString('base64');
 const body={sucursal_id:ids.sucursalA,file_base64};const preview=await f.request('/api/import/inventory/preview',{token:f.tokenA,method:'POST',body});assert.equal(preview.status,200);assert.equal(preview.data.errores,0);assert.equal(preview.data.valor_total,3.61);
 const commit=await f.request('/api/import/inventory/commit',{token:f.tokenA,method:'POST',body:{...body,preview_sha256:preview.data.sha256}});assert.equal(commit.status,201,JSON.stringify(commit.data));assert.equal(commit.data.valor_total,3.61);
 const stored=(await f.query("SELECT l.costo_unitario::text cost,m.costo_unitario::text movement FROM productos p JOIN lotes l ON l.producto_id=p.id JOIN movimientos_inventario m ON m.lote_id=l.id WHERE p.empresa_id=$1 AND p.codigo_interno='COST8'",[ids.empresaA])).rows;assert.equal(stored.length,1);assert.equal(stored[0].cost,'1.20333333');assert.equal(stored[0].movement,'1.20333333');
 const found=await f.request('/api/products?sucursal_id='+ids.sucursalA+'&q=COST8',{token:f.tokenA});assert.equal(found.status,200);const items=Array.isArray(found.data)?found.data:found.data.items;assert.equal(Number(items.find(p=>p.codigo_interno==='COST8').costo_compra),1.20333333);
});
