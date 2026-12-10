import test from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';
import {previewStockCount} from '../server/src/stock-count-preview.js';import {countPlan} from '../server/src/inventory-count.js';
import {createFixture,ids} from './helpers/initial-inventory-template-fixture.js';
import ExcelJS from 'exceljs';
const parsed=rows=>({sheet:'Conteo físico',rows,omitidos:0,filas_leidas:rows.length});
const item=(code,target=8,baseline=10)=>({row:2,codigo_interno:code,nombre:code,stock:target,stock_exportado:baseline,errors:[]});
test('5.000 productos: balances y cronología en dos consultas SELECT, sin consultas por fila',async()=>{
 const branch=randomUUID(),company=randomUUID(),products=Array.from({length:5000},(_,i)=>({id:randomUUID(),code:'COUNT-'+i,lots:[randomUUID(),randomUUID()]}));let queries=0;
 const db={query:async(sql,args)=>{queries++;assert.match(sql,/^select /);if(sql.includes('p.codigo_interno=any')){assert.equal(args[0],company);assert.equal(args[2],branch);return{rows:products.flatMap(p=>p.lots.map((id,i)=>({producto_id:p.id,codigo_interno:p.code,nombre:p.code,lote_id:id,numero_lote:'REAL-'+i,cantidad_disponible:5,costo_unitario:2,cantidad_inicial:5,fecha_vencimiento:'2028-01-01'})))};}assert(sql.includes('first_at'));assert.equal(args[1],branch);return{rows:products.flatMap(p=>p.lots.map((id,i)=>({id,first_at:String(i+1),last_at:String(i+1),observed_at:String(i+1)})))};}};
 const start=performance.now(),result=await previewStockCount(db,company,branch,parsed(products.map((p,i)=>({...item(p.code),row:i+2}))));assert.equal(queries,2);assert.equal(result.total,5000);assert.equal(result.cambios,5000);assert.equal(result.errores,0);assert.equal(result.rows.length,500);console.log('COUNT_PREVIEW_5000_MS='+Math.round(performance.now()-start));
});
test('Sin filas válidas no consulta la base; mantiene errores y omisiones',async()=>{const r=item('BAD');r.errors=['Stock inválido'];const d=parsed([r]);d.omitidos=3;d.filas_leidas=4;const result=await previewStockCount({query:async()=>{throw Error('No debe consultar')}},'A','S',d);assert.equal(result.errores,1);assert.equal(result.omitidos,3);assert.equal(result.filas_leidas,4);});
test('API real valida Excel de 1.934 productos con SQL en base ficticia, sin modificar stock',async t=>{
 const f=await createFixture();t.after(()=>f.close());
 await f.query("insert into productos(empresa_id,codigo_interno,nombre) select $1,'LOAD-'||n,'Producto ficticio carga '||n from generate_series(1,1934) n",[ids.empresaA]);
 await f.query("insert into producto_sucursal(producto_id,sucursal_id,origen) select p.id,$2,'operacion' from productos p where p.empresa_id=$1 and p.codigo_interno like 'LOAD-%'",[ids.empresaA,ids.sucursalA]);
 await f.query("insert into lotes(producto_id,sucursal_id,numero_lote,cantidad_inicial,cantidad_disponible,costo_unitario) select p.id,$2,'LOTE-'||n,5,5,2 from productos p cross join generate_series(1,2) n where p.empresa_id=$1 and p.codigo_interno like 'LOAD-%'",[ids.empresaA,ids.sucursalA]);
 await f.query("insert into movimientos_inventario(empresa_id,sucursal_id,producto_id,lote_id,tipo,cantidad,costo_unitario,created_at) select $1,$2,l.producto_id,l.id,'COMPRA',5,2,case l.numero_lote when 'LOTE-1' then timestamp '2025-01-01' else timestamp '2025-06-01' end from lotes l join productos p on p.id=l.producto_id where p.empresa_id=$1 and l.sucursal_id=$2 and p.codigo_interno like 'LOAD-%'",[ids.empresaA,ids.sucursalA]);
 const w=new ExcelJS.Workbook(),s=w.addWorksheet('Conteo físico'),info=w.addWorksheet('Información');info.getCell('B1').value='EDUXFAC_CONTEO_V1';info.getCell('B2').value=ids.sucursalA;s.addRow(['Código interno','Código de barras','Producto','Stock del sistema','Stock físico']);for(let n=1;n<=1934;n++)s.addRow(['LOAD-'+n,null,'Producto ficticio carga '+n,10,9]);
 const file_base64=Buffer.from(await w.xlsx.writeBuffer()).toString('base64');
 const snapshot=async()=>JSON.stringify((await f.query('select (select count(*) from ajustes_inventario) ajustes,(select count(*) from movimientos_inventario) movimientos,(select jsonb_agg(l order by id) from lotes l) lotes')).rows),before=await snapshot();
 const start=performance.now(),r=await f.request('/api/import/stock-only/preview',{method:'POST',token:f.tokenA,body:{sucursal_id:ids.sucursalA,file_base64}});console.log('COUNT_HTTP_PREVIEW_1934_MS='+Math.round(performance.now()-start));assert.equal(r.status,200,JSON.stringify(r.data));assert.equal(r.data.total,1934);assert.equal(r.data.cambios,1934);assert.equal(r.data.errores,0);assert.equal(await snapshot(),before);
});
test('Lotes reales, sin lote, fechas ausentes, stock cambiado y aislamiento coinciden con countPlan original',async t=>{
 const f=await createFixture();t.after(()=>f.close());
 const first=(await f.query('select id from lotes where producto_id=$1 and sucursal_id=$2',[ids.productoA,ids.sucursalA])).rows[0];
 const second=randomUUID();await f.query("insert into lotes(id,producto_id,sucursal_id,numero_lote,cantidad_inicial,cantidad_disponible,costo_unitario) values($1,$2,$3,'SEGUNDO',20,20,3)",[second,ids.productoA,ids.sucursalA]);
 await f.query("insert into movimientos_inventario(empresa_id,sucursal_id,producto_id,lote_id,tipo,cantidad,costo_unitario,created_at) values($1,$2,$3,$4,'COMPRA',10,2,'2025-01-01'),($1,$2,$3,$5,'COMPRA',20,3,'2025-06-01')",[ids.empresaA,ids.sucursalA,ids.productoA,first.id,second]);
 await f.query("insert into lotes(producto_id,sucursal_id,numero_lote,cantidad_inicial,cantidad_disponible) values($1,$2,'NO-MEZCLAR',999,999)",[ids.productoA,ids.sucursalA2]);
 const missing=randomUUID();await f.query("insert into productos(id,empresa_id,codigo_interno,nombre) values($1,$2,'UNLOTTED','Sin lote ficticio')",[missing,ids.empresaA]);await f.query("insert into producto_sucursal(producto_id,sucursal_id,origen) values($1,$2,'operacion')",[missing,ids.sucursalA]);
 await f.query("insert into lotes(producto_id,sucursal_id,numero_lote,cantidad_inicial,cantidad_disponible) values($1,$2,null,5,5),($1,$2,'LEGACY',5,5)",[missing,ids.sucursalA]);
 const snapshot=async()=>JSON.stringify((await f.query('select (select jsonb_agg(l order by id) from lotes l) lotes,(select jsonb_agg(m order by id) from movimientos_inventario m) movimientos,(select jsonb_agg(a order by id) from ajustes_inventario a) ajustes')).rows);
 const before=await snapshot(),beforeB=await f.snapshotB();
 for(const [code,id,baseline,targets] of [['P-A',ids.productoA,30,[8,30,33]],['UNLOTTED',missing,10,[0,10,13]]]){
  const lots=(await f.query('select id,numero_lote,fecha_vencimiento::text fecha_vencimiento,costo_unitario,cantidad_inicial,cantidad_disponible from lotes where producto_id=$1 and sucursal_id=$2 order by id',[id,ids.sucursalA])).rows;
  for(const target of targets){let queries=0;const result=await previewStockCount({query:async(...args)=>{queries++;return f.query(...args)}},ids.empresaA,ids.sucursalA,parsed([item(code,target,baseline)]));const original=await countPlan({query:f.query},id,ids.sucursalA,{lots,total:baseline},target,baseline);assert.equal(result.errores,0);assert.equal(result.rows[0].observacion,original.observation);assert.equal(result.rows[0].lote_destino,original.lot?.id||null);assert.equal(result.rows[0].diferencia,original.diff);assert(queries<=2);}
 }
 const stale=await previewStockCount({query:f.query},ids.empresaA,ids.sucursalA,parsed([item('P-A',8,29)]));assert.equal(stale.errores,1);assert.match(stale.rows[0].errors[0],/stock cambió/);
 const foreign=await previewStockCount({query:f.query},ids.empresaA,ids.sucursalA,parsed([item('P-B')]));assert.equal(foreign.errores,1);assert.match(foreign.rows[0].errors[0],/no encontrado/);
 assert.equal(await snapshot(),before);assert.deepEqual(await f.snapshotB(),beforeB);
});
