import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import path from 'node:path';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import {countWorkbook} from '../server/src/inventory-count.js';
import {createFixture,ids} from './helpers/initial-inventory-template-fixture.js';

test('Excel printing sheet: printable summary, editable fields and unchanged import',async t=>{
 const f=await createFixture();t.after(()=>f.close());
 await f.query('update lotes set costo_unitario=5 where producto_id=$1 and sucursal_id=$2',[ids.productoA,ids.sucursalA]);
 const initial=(await f.query('select cantidad_disponible,costo_unitario from lotes order by id')).rows;
 const buffer=await countWorkbook({query:f.query},ids.empresaA,ids.sucursalA);
 const zip=await JSZip.loadAsync(buffer);
 assert.match((await zip.file('xl/workbook.xml').async('string')).replaceAll('&apos;',"'"),/'IMPRESION'!\$B\$2:\$E\$72/);
 const wb=new ExcelJS.Workbook();await wb.xlsx.load(buffer);
 const print=wb.getWorksheet('IMPRESION'),source=wb.worksheets[0];
 assert.deepEqual(wb.worksheets.map(s=>s.name),['Conteo físico','Información','IMPRESION']);
 assert.equal(print.pageSetup.paperSize,undefined);assert.equal(print.pageSetup.orientation,'portrait');
 assert.equal(print.pageSetup.printArea,'B2:E72');assert.equal(print.pageSetup.fitToWidth,1);assert.equal(print.pageSetup.fitToHeight,1);
 assert.equal(print.pageSetup.fitToPage,true);assert.equal(print.pageSetup.usePrinterDefaults,true);
 assert.equal(print.getCell('B21').font.size,12);assert.equal(print.getCell('D21').font.size,15);
 for(let r=2;r<=72;r++)for(let c=2;c<=5;c++)assert.equal(print.getCell(r,c).font.bold,true,`Bold ${r}:${c}`);
 const height=Array.from({length:71},(_,i)=>print.getRow(i+2).height).reduce((sum,h)=>sum+h,0);
 assert.ok(height<970,'Compact receipt should need only modest vertical scaling on 80 x 297 mm');
 assert.equal(print.views[0].showGridLines,false);
 for(const address of ['B14','B18','D18','D23','B35','D35','B42','B54','B61','B68'])assert.equal(print.getCell(address).protection.locked,false,address);
 for(const address of ['D21','D22','D24','D25','D39'])assert.notEqual(print.getCell(address).protection?.locked,false,address);
 assert.equal(print.getCell('D23').value,0);assert.equal(print.getCell('D24').value.formula,'D21-D22-D23');
 assert.equal(print.getCell('D21').value.formula,"'Conteo físico'!H3");
 assert.equal(print.getCell('D22').value.formula,"'Conteo físico'!I3");
 assert.equal(print.getCell('D25').value.formula,"'Conteo físico'!L3");
 for(let r=42;r<=48;r++){
  assert.equal(print.getCell(`B${r}`).protection.locked,false);
  print.getCell(`B${r}`).value='Conclusión '+r;
 }
 assert.notEqual(print.getCell('B42').value,print.getCell('B43').value);
 assert.deepEqual(['B50','B57','B64'].map(a=>print.getCell(a).value),['TRABAJADOR 1','TRABAJADOR 2','RESPONSABLE']);
 assert.equal(source.columnCount,13);assert.equal(source.getCell('E2').value,null);
 assert.deepEqual((await f.query('select cantidad_disponible,costo_unitario from lotes order by id')).rows,initial);

 await t.test('printing fields cannot change import targets, costs or prices',async()=>{
  source.getCell('E2').value=8;
  print.getCell('B14').value='Responsable ficticio';print.getCell('D23').value=1000;
  print.getCell('D35').value=25;print.getCell('B42').value='Observaciones de prueba';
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
  assert.equal(sheet.getCell('B21').value,'Unidades faltantes');
  assert.equal(limited.worksheets[0].columnCount,8);
 });

 await t.test('download embeds only the authenticated company logo and name',async()=>{
  const logo='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j4d0AAAAASUVORK5CYII=';
  await f.query('update empresas set logo_data=$2,nombre_comercial=$3 where id=$1',[ids.empresaA,logo,'BOTICA A']);
  await f.query('update empresas set logo_data=$2,nombre_comercial=$3 where id=$1',[ids.empresaB,'','BOTICA B']);
  const response=await fetch(f.base+'/api/import/stock-only/template?sucursal_id='+ids.sucursalA,{headers:{Authorization:'Bearer '+f.tokenA}});
  assert.equal(response.status,200);
  const output=new ExcelJS.Workbook();await output.xlsx.load(Buffer.from(await response.arrayBuffer()));
  const sheet=output.getWorksheet('IMPRESION');assert.equal(sheet.getImages().length,1);
  assert.equal(sheet.getCell('B6').value,'BOTICA A');
  const image=output.getImage(sheet.getImages()[0].imageId);
  assert.equal(Buffer.from(image.buffer).toString('base64'),logo.split(',')[1]);
  assert.equal((await f.request('/api/import/stock-only/template?sucursal_id='+ids.sucursalB,{token:f.tokenA})).status,403);
 });
});

test('Six-product workbook sample for recalculation and visual checks',async()=>{
 const rows=[
  ['P001','PARACETAMOL 500 MG',20,18,5],['P002','ALCOHOL 70 120 ML',10,15,4],
  ['P003','VITAMINA C 500 MG',30,20,3],['P004','GASAS ESTERILES',12,12,2],
  ['P005','JERINGA 5 ML',8,10,2],['P006','IBUPROFENO 400 MG',15,13,5]
 ].map(([codigo_interno,nombre,stock,physical,cost],i)=>({id:'P'+i,codigo_interno,nombre,stock,physical,valor:stock*cost,precio:cost*2,cost,ultimo_costo:cost,origen_costo:'LOTE_SIN_FECHA'}));
 const lots=rows.map(p=>({id:p.id,producto_id:p.id,numero_lote:'REAL',cantidad_disponible:p.stock,costo_unitario:p.cost,costo_verificable:true}));
 const db={query:async sql=>{
  if(sql.includes('select inventory.*'))return{rows};
  if(sql.includes('select l.id,l.producto_id'))return{rows:lots};
  if(sql.includes('select nombre from sucursales'))return{rows:[{nombre:'BOTICA DEMOSTRACION'}]};
  throw Error('Unexpected query');
 }};
 const branding={nombre_comercial:'BOTICA DEMOSTRACION'};
 if(process.env.EDUXFAC_PRINT_LOGO_FILE)branding.logo_data='data:image/png;base64,'+(await readFile(process.env.EDUXFAC_PRINT_LOGO_FILE)).toString('base64');
 const wb=new ExcelJS.Workbook();await wb.xlsx.load(await countWorkbook(db,'COMPANY','BRANCH',{branding}));
 const ws=wb.worksheets[0],print=wb.getWorksheet('IMPRESION');
 rows.forEach((r,i)=>{ws.getCell('E'+(i+2)).value=r.physical;});
 print.getCell('B14').value='RESPONSABLE FICTICIO';
 print.getCell('B18').value=new Date('2026-12-01T12:00:00Z');print.getCell('D18').value=new Date('2026-12-21T12:00:00Z');
 print.getCell('D23').value=10;print.getCell('B42').value='Revisar la recepción y el registro de productos.';
 print.getCell('B43').value='Verificar las diferencias antes de confirmar el conteo.';
 print.getCell('B54').value='TRABAJADOR A';print.getCell('B61').value='TRABAJADOR B';print.getCell('B68').value='RESPONSABLE';
 if(process.env.EDUXFAC_PRINT_SAMPLE_DIR){
  print.pageSetup.printArea='B$2:E$72';
  await mkdir(process.env.EDUXFAC_PRINT_SAMPLE_DIR,{recursive:true});
  await writeFile(path.join(process.env.EDUXFAC_PRINT_SAMPLE_DIR,'Conteo_Fisico_Impresion_Ejemplo.xlsx'),Buffer.from(await wb.xlsx.writeBuffer()));
 }
 assert.equal(print.getCell('D21').value.formula,"'Conteo físico'!H8");
});
