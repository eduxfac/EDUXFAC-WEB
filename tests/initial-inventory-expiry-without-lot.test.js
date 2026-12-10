import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import {INITIAL_COLUMNS,parseInitialWorkbook,initialSummary} from '../server/src/initial-inventory.js';
import {createFixture,ids} from './helpers/initial-inventory-template-fixture.js';
const product=(n,extra={})=>({codigo_interno:'EXPIRY-QA-'+n,nombre:'Producto ficticio '+n,unidad_medida:'UNIDAD',stock:3,stock_minimo:0,costo:2,precio:4,lote:'LOTE-'+n,vencimiento:'01/07/2027',...extra});
async function workbook(rows){const w=new ExcelJS.Workbook(),s=w.addWorksheet('Inventario inicial');s.addRow(INITIAL_COLUMNS.map(c=>c[1]));rows.forEach(row=>s.addRow(INITIAL_COLUMNS.map(c=>row[c[0]]??null)));return Buffer.from(await w.xlsx.writeBuffer()).toString('base64');}
test('Preview identifica cada fecha sin lote, conserva fecha y código, incluso sin existencias',async()=>{
 const p=await parseInitialWorkbook(await workbook([product(1,{lote:''}),product(2,{lote:'   ',stock:0}),product(3)])),summary=initialSummary(p);
 assert.equal(summary.errores,2);assert.deepEqual(summary.errors.map(e=>e.row),[2,3]);assert.deepEqual(summary.errors.map(e=>e.codigo),['EXPIRY-QA-1','EXPIRY-QA-2']);
 assert(summary.errors.every(e=>e.errors.some(s=>s.includes('Vencimiento informado sin número de lote'))));
 assert.equal(p.rows[0].vencimiento,'2027-07-01');assert.equal(p.rows[0].lote,'');assert.equal(p.rows[2].errors.length,0);
});
test('Lote real con fecha y saldo sin lote ni fecha siguen siendo válidos',async()=>{
 const p=await parseInitialWorkbook(await workbook([product(1),product(2,{lote:'',vencimiento:''}),product(3,{vencimiento:''})]));assert.equal(initialSummary(p).errores,0);
});
test('API muestra error antes de confirmar y commit directo no escribe; archivo corregido sí guarda',async t=>{
 const f=await createFixture();t.after(()=>f.close());const beforeB=await f.snapshotB();
 const request=(route,body)=>f.request('/api/import/inventory/'+route,{method:'POST',token:f.tokenA,body:{sucursal_id:ids.sucursalA,...body}});
 const counts=async()=>(await f.query('select (select count(*) from productos)::int productos,(select count(*) from lotes)::int lotes,(select count(*) from movimientos_inventario)::int movimientos,(select count(*) from precios_producto)::int precios,(select count(*) from inventario_inicial_importaciones)::int importaciones')).rows[0];
 const rows=[product(1),product(2,{lote:''})],file_base64=await workbook(rows),before=await counts();
 const preview=await request('preview',{file_base64});assert.equal(preview.status,200);assert.equal(preview.data.errores,1);assert.equal(preview.data.errors[0].row,3);assert.equal(preview.data.rows.find(r=>r.row===3).nombre,rows[1].nombre);assert.match(preview.data.errors[0].errors.join(' '),/Vencimiento informado sin número de lote/);
 const commit=await request('commit',{file_base64,preview_sha256:preview.data.sha256});assert.equal(commit.status,400);assert.match(commit.data.error,/Corrija los errores del archivo/);assert.deepEqual(await counts(),before);assert.deepEqual(await f.snapshotB(),beforeB);
 const fixed=await workbook(rows.map((r,i)=>i===1?{...r,lote:'LOTE-REAL-2'}:r)),p2=await request('preview',{file_base64:fixed});assert.equal(p2.data.errores,0);const c2=await request('commit',{file_base64:fixed,preview_sha256:p2.data.sha256});assert.equal(c2.status,201,JSON.stringify(c2.data));assert.equal(c2.data.creados,2);assert.equal(c2.data.lotes_creados,2);assert.deepEqual(await f.snapshotB(),beforeB);
});
