import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import ExcelJS from 'exceljs';
import {countWorkbook} from '../server/src/inventory-count.js';
import {createFixture,ids} from './helpers/initial-inventory-template-fixture.js';

test('Excel printing sheet: printable summary, editable fields and unchanged import',async t=>{
 const f=await createFixture();t.after(()=>f.close());
 await f.query('update lotes set costo_unitario=5 where producto_id=$1 and sucursal_id=$2',[ids.productoA,ids.sucursalA]);
 const initial=(await f.query('select cantidad_disponible,costo_unitario from lotes order by id')).rows;
 const buffer=await countWorkbook({query:f.query},ids.empresaA,ids.sucursalA);
 const wb=new ExcelJS.Workbook();await wb.xlsx.load(buffer);
 const print=wb.getWorksheet('IMPRESION'),source=wb.worksheets[0];
 assert.deepEqual(wb.worksheets.map(s=>s.name),['Conteo físico','Información','IMPRESION']);
 assert.equal(print.pageSetup.paperSize,9);assert.equal(print.pageSetup.orientation,'portrait');
 assert.equal(print.pageSetup.printArea,'B2:H43');assert.equal(print.pageSetup.fitToWidth,1);assert.equal(print.pageSetup.fitToHeight,1);
 assert.equal(print.views[0].showGridLines,false);
 for(const address of ['E6','B9','E9','E15','B23','E23','B31'])assert.equal(print.getCell(address).protection.locked,false,address);
 for(const address of ['E13','E14','E16','E17','E28'])assert.notEqual(print.getCell(address).protection?.locked,false,address);
 assert.equal(print.getCell('E15').value,0);assert.match(print.getCell('E16').value.formula,/E13-E14-E15/);
 assert.match(print.getCell('E17').value.formula,/K62/);
 assert.match(print.getCell('I61').value.formula,/F61\*H61/);
 assert.match(print.getCell('J61').value.formula,/G61\*H61/);
 assert.match(print.getCell('K61').value.formula,/E61\*H61/);
 assert.equal(source.columnCount,13);assert.equal(source.getCell('E2').value,null);
 assert.deepEqual((await f.query('select cantidad_disponible,costo_unitario from lotes order by id')).rows,initial);

 await t.test('printing fields cannot change import targets, costs or prices',async()=>{
  source.getCell('E2').value=8;
  print.getCell('E6').value='Responsable ficticio';print.getCell('E15').value=1000;
  print.getCell('E23').value=25;print.getCell('B31').value='Observaciones de prueba';
  const r=await f.request('/api/import/stock-only/commit',{token:f.tokenA,method:'POST',body:{sucursal_id:ids.sucursalA,file_base64:Buffer.from(await wb.xlsx.writeBuffer()).toString('base64')}});
  assert.equal(r.status,201,JSON.stringify(r.data));
  const row=(await f.query('select cantidad_disponible,costo_unitario from lotes where producto_id=$1 and sucursal_id=$2',[ids.productoA,ids.sucursalA])).rows[0];
  assert.equal(Number(row.cantidad_disponible),8);assert.equal(Number(row.costo_unitario),5);
 });

 await t.test('without cost permissions the printing sheet has quantities only',async()=>{
  const limited=new ExcelJS.Workbook();await limited.xlsx.load(await countWorkbook({query:f.query},ids.empresaA,ids.sucursalA,{showFinancials:false}));
  const sheet=limited.getWorksheet('IMPRESION');
  const values=[];sheet.eachRow(row=>row.eachCell(cell=>values.push(JSON.stringify(cell.value))));
  assert.ok(!values.some(s=>/Sobrantes de cuaderno|Valoración|Costo|!J\d|!K\d/.test(s)));
  assert.equal(sheet.getCell('B13').value,'Unidades faltantes');
  assert.equal(limited.worksheets[0].columnCount,8);
 });
});

test('Six-product workbook sample for recalculation and visual checks',async()=>{
 const rows=[
  ['P001','PARACETAMOL 500 MG',20,18,5],['P002','ALCOHOL 70 120 ML',10,15,4],
  ['P003','VITAMINA C 500 MG',30,20,3],['P004','GASAS ESTERILES',12,12,2],
  ['P005','JERINGA 5 ML',8,10,2],['P006','IBUPROFENO 400 MG',15,13,5]
 ].map(([codigo_interno,nombre,stock,physical,cost],i)=>({id:'P'+i,codigo_interno,nombre,stock,physical,valor:stock*cost,precio:cost*2,cost}));
 const lots=rows.map(p=>({id:p.id,producto_id:p.id,numero_lote:'REAL',cantidad_disponible:p.stock,costo_unitario:p.cost,costo_verificable:true}));
 const db={query:async sql=>{
  if(sql.includes('select inventory.*'))return{rows};
  if(sql.includes('select l.id,l.producto_id'))return{rows:lots};
  if(sql.includes('select nombre from sucursales'))return{rows:[{nombre:'BOTICA DEMOSTRACION'}]};
  throw Error('Unexpected query');
 }};
 const wb=new ExcelJS.Workbook();await wb.xlsx.load(await countWorkbook(db,'COMPANY','BRANCH'));
 const ws=wb.worksheets[0],print=wb.getWorksheet('IMPRESION');
 rows.forEach((r,i)=>{ws.getCell('E'+(i+2)).value=r.physical;});
 print.getCell('E6').value='RESPONSABLE FICTICIO';
 print.getCell('B9').value=new Date('2026-12-01T12:00:00Z');print.getCell('E9').value=new Date('2026-12-21T12:00:00Z');
 print.getCell('E15').value=10;print.getCell('B31').value='Ejemplo con datos ficticios. Revisar diferencias antes de confirmar el conteo.';
 if(process.env.EDUXFAC_PRINT_SAMPLE_DIR){
  await mkdir(process.env.EDUXFAC_PRINT_SAMPLE_DIR,{recursive:true});
  await writeFile(path.join(process.env.EDUXFAC_PRINT_SAMPLE_DIR,'Conteo_Fisico_Impresion_Ejemplo.xlsx'),Buffer.from(await wb.xlsx.writeBuffer()));
 }
 assert.equal(print.getCell('E13').value.formula,'IF(L67=0,"Pendiente",IF(M67>0,"Revisar costos",I67))');
});
