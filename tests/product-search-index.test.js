import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../public/product-search-index.js',import.meta.url),'utf8');
const row=(id,extra={})=>({id:String(id),nombre:'SH HYS '+id,codigo_interno:'P'+id,codigo_barras:'775'+id,principio_activo:'COMPONENTE',activo:true,...extra});
function fixture(api){
 const c=vm.createContext({AbortController});vm.runInContext(source,c);
 let time=0;const context={token:'SESSION-A',branch:'BRANCH-A',sales:true,admin:true},ready=[];
 const index=c.createProductSearchIndex({api,getContext:()=>context,onReady:scope=>ready.push(scope),now:()=>time,ttl:60000});
 return {index,context,ready,advance:ms=>time+=ms};
}
test('precarga todas las páginas antes de ofrecer resultados; buscar no hace solicitudes',async()=>{
 const calls=[];let resolveSecond;
 const f=fixture(async url=>{calls.push(url);return calls.length===1?{rows:[row(1)],next_cursor:'NEXT'}:new Promise(resolve=>resolveSecond=resolve);});
 const loading=f.index.ensure('sales');await new Promise(resolve=>setImmediate(resolve));
 assert.equal(f.index.search('sales','hys'),null);assert.match(calls[1],/after=NEXT/);
 resolveSecond({rows:[row(2)],next_cursor:null});assert.equal(await loading,true);
 assert.equal(f.index.search('sales','hys').total,2);
 assert.equal(f.index.search('sales','7752').rows[0].id,'2');
 await f.index.ensure('sales');assert.equal(calls.length,2);assert.deepEqual(f.ready,['sales']);
});
test('prioriza códigos exactos y conserva los campos de búsqueda de cada módulo',async()=>{
 const rows=[row(1,{nombre:'Otra marca',codigo_interno:'hys',codigo_anterior:'ANTIGUO'}),row(2,{nombre:'HYS'}),row(3,{nombre:'HYS shampoo'}),row(4,{nombre:'SH HYS'})];
 const f=fixture(async()=>({rows,next_cursor:null}));await f.index.ensure('sales');await f.index.ensure('admin');
 assert.deepEqual(Array.from(f.index.search('sales','hys').rows,p=>p.id),['1','2','3','4']);
 assert.equal(f.index.search('sales','componente').total,4);assert.equal(f.index.search('admin','componente').total,0);
 assert.equal(f.index.search('sales','antiguo').total,1);assert.equal(f.index.search('admin','antiguo').total,0);
 assert.equal(f.index.search('sales','%'),null);assert.equal(f.index.search('sales','_'),null);
 assert.equal(f.index.search('sales','').total,4);assert.equal(f.index.search('admin',''),null);
});
test('conserva stock y precio de venta precargados sin costos; no recorta las coincidencias buscables',async()=>{
 const f=fixture(async()=>({rows:Array.from({length:65},(_,i)=>row(i,{stock:123,precio:22,costo:9})),next_cursor:null}));
 await f.index.ensure('sales');const match=f.index.search('sales','hys');assert.equal(match.rows.length,30);assert.equal(match.total,65);
 const p=f.index.search('sales','P64').rows[0];assert.equal(p.id,'64');
 assert.equal(p.stock,123);assert.equal(p.precio,22);for(const key of ['costo','fields'])assert(!Object.hasOwn(p,key));
});
test('precio cero y decimales se conservan; datos ausentes o inválidos no se convierten en cero',async()=>{
 const f=fixture(async()=>({rows:[row(1,{precio:'0.00'}),row(2,{precio:'19.90'}),row(3,{precio:null}),row(4,{precio:''}),row(5,{precio:'abc'}),row(6,{precio:-1})],next_cursor:null}));
 await f.index.ensure('sales');const rows=f.index.search('sales','').rows;
 assert.equal(rows.find(p=>p.id==='1').precio,0);assert.equal(rows.find(p=>p.id==='2').precio,19.9);
 for(const id of ['3','4','5','6'])assert(!Object.hasOwn(rows.find(p=>p.id===id),'precio'));
});
test('conserva fechas reales y ausencia confirmada; rechaza fechas inválidas y texto inyectado',async()=>{
 const values=['2099-05-04',null,undefined,'2027-02-30','<img src=x>','','2028-02-29'],f=fixture(async()=>({rows:values.map((fecha_vencimiento,i)=>row(i,{fecha_vencimiento})),next_cursor:null}));
 await f.index.ensure('sales');const rows=f.index.search('sales','').rows;
 assert.equal(rows.find(p=>p.id==='0').fecha_vencimiento,'2099-05-04');assert.equal(rows.find(p=>p.id==='1').fecha_vencimiento,null);
 assert.equal(rows.find(p=>p.id==='6').fecha_vencimiento,'2028-02-29');
 for(const id of ['2','3','4','5'])assert(!Object.hasOwn(rows.find(p=>p.id===id),'fecha_vencimiento'));
});
test('catálogo inicial sin texto ordenado por nombre; stock cero, fracciones y ausencias se distinguen',async()=>{
 const f=fixture(async()=>({rows:[row(1,{nombre:'ZINC',stock:'0.000'}),row(2,{nombre:'3 GEL',stock:'11.125'}),row(3,{nombre:'ACEITE',stock:null}),row(4,{nombre:'DATO INVALIDO',stock:'abc'})],next_cursor:null}));
 await f.index.ensure('sales');const match=f.index.search('sales','');
 assert.deepEqual(Array.from(match.rows,p=>p.nombre),['3 GEL','ACEITE','DATO INVALIDO','ZINC']);
 assert.equal(match.rows[0].stock,11.125);assert.equal(match.rows[3].stock,0);assert(!Object.hasOwn(match.rows[1],'stock'));assert(!Object.hasOwn(match.rows[2],'stock'));
});
test('cambiar sucursal o sesión descarta los datos y las respuestas pendientes',async()=>{
 for(const [field,value] of [['branch','BRANCH-B'],['token','SESSION-B']]){
  let resolve;const f=fixture(()=>new Promise(r=>resolve=r));const pending=f.index.ensure('sales');await Promise.resolve();
  f.context[field]=value;assert.equal(f.index.search('sales','hys'),null);
  resolve({rows:[row(1)],next_cursor:null});assert.equal(await pending,false);assert.equal(f.index.search('sales','hys'),null);assert.deepEqual(f.ready,[]);
 }
});
test('carga compartida, invalidación por cambios, caducidad y actualización de productos',async()=>{
 let calls=0;const f=fixture(async()=>({rows:[row(++calls)],next_cursor:null}));
 await Promise.all([f.index.ensure('sales'),f.index.ensure('sales')]);assert.equal(calls,1);
 f.advance(60000);assert.equal(f.index.search('sales','hys'),null);await f.index.ensure('sales');assert.equal(f.index.search('sales','hys').rows[0].id,'2');
 f.index.invalidate();assert.equal(f.index.search('sales','hys'),null);await f.index.ensure('sales');assert.equal(calls,3);
});
test('sin permisos no precarga; revocar permisos o sesión retira el catálogo',async()=>{
 let calls=0;const f=fixture(async()=>{calls++;return{rows:[row(1)],next_cursor:null};});
 f.context.sales=false;assert.equal(await f.index.ensure('sales'),false);assert.equal(calls,0);
 f.context.sales=true;await f.index.ensure('sales');f.context.sales=false;assert.equal(f.index.search('sales','hys'),null);
 f.context.token=null;assert.equal(await f.index.ensure('admin'),false);assert.equal(calls,1);
});
test('fallo de red y páginas inválidas dejan disponible la búsqueda remota; 403 retira la copia',async()=>{
 let mode='ok';const f=fixture(async()=>{if(mode==='offline')throw Error('Network');if(mode==='denied')throw Object.assign(Error('Denied'),{status:403});return {rows:[row(1)],next_cursor:null};});
 await f.index.ensure('sales');mode='offline';assert.equal(await f.index.ensure('sales',{force:true}),false);assert.equal(f.index.search('sales','hys').total,1);
 mode='denied';assert.equal(await f.index.ensure('sales',{force:true}),false);assert.equal(f.index.search('sales','hys'),null);
 const invalid=fixture(async()=>({rows:[row(1)],next_cursor:'repeat'}));assert.equal(await invalid.index.ensure('sales'),false);assert.equal(invalid.index.search('sales','hys'),null);
});
test('laboratorio llega primero y ganancia después, sin bloquear la precarga ni conservar el costo',async()=>{
 const calls=[];let resolveProfit;
 const f=fixture(async url=>{
  calls.push(url);if(url.includes('/search-profit'))return new Promise(resolve=>resolveProfit=resolve);
  return {rows:[row(1,{laboratorio:'LAB DEMO',stock:7,precio:5,fecha_vencimiento:null,costo_compra:2,ganancia_porcentaje:999})],next_cursor:null,can_preload_profit:true};
 });
 assert.equal(await f.index.ensure('sales'),true);assert.equal(calls.length,2);
 let p=f.index.search('sales','hys').rows[0];assert.equal(p.laboratorio,'LAB DEMO');assert.equal(p.ganancia_porcentaje,undefined);assert(!Object.hasOwn(p,'costo_compra'));
 assert.equal(p.__searchPending,true);
 resolveProfit({rows:[{id:'1',ganancia_porcentaje:150,costo_compra:2}],next_cursor:null});await new Promise(resolve=>setImmediate(resolve));
 p=f.index.search('sales','hys').rows[0];assert.equal(p.ganancia_porcentaje,150);assert.equal(p.stock,7);assert(!Object.hasOwn(p,'costo_compra'));
 assert.equal(p.__searchPending,false);
});
test('ganancia en varias páginas admite cero, negativos y costo desconocido',async()=>{
 const calls=[];const f=fixture(async url=>{
  calls.push(url);
  if(url.includes('/search-profit'))return url.includes('after=NEXT')?{rows:[{id:'3',ganancia_porcentaje:null}],next_cursor:null}:{rows:[{id:'1',ganancia_porcentaje:0},{id:'2',ganancia_porcentaje:-50}],next_cursor:'NEXT'};
  return {rows:[row(1),row(2),row(3)],next_cursor:null,can_preload_profit:true};
 });
 await f.index.ensure('sales');await new Promise(resolve=>setImmediate(resolve));
 const rows=f.index.search('sales','hys').rows;assert.equal(rows[0].ganancia_porcentaje,0);assert.equal(rows[1].ganancia_porcentaje,-50);assert.equal(rows[2].ganancia_porcentaje,null);
 assert.equal(calls.length,3);assert.match(calls[2],/after=NEXT/);
});
test('fallar la ganancia no elimina nombres ni stock; sin autorización no la solicita',async()=>{
 const calls=[];const f=fixture(async url=>{
  calls.push(url);if(url.includes('/search-profit'))throw Error('Network');
  return {rows:[row(1,{stock:7})],next_cursor:null,can_preload_profit:true};
 });
 await f.index.ensure('sales');await new Promise(resolve=>setImmediate(resolve));assert.equal(f.index.search('sales','hys').rows[0].stock,7);
 let deniedCalls=0;const denied=fixture(async()=>{deniedCalls++;return{rows:[row(1)],next_cursor:null};});await denied.index.ensure('sales');await new Promise(resolve=>setImmediate(resolve));assert.equal(deniedCalls,1);
});
test('cambiar sesión, sucursal o invalidar descarta una ganancia pendiente',async()=>{
 for(const kind of ['branch','token','mutation']){
  let resolveProfit;const f=fixture(async url=>url.includes('/search-profit')?new Promise(resolve=>resolveProfit=resolve):{rows:[row(1)],next_cursor:null,can_preload_profit:true});
  await f.index.ensure('sales');if(kind==='mutation')f.index.invalidate();else f.context[kind]='OTHER';
  resolveProfit({rows:[{id:'1',ganancia_porcentaje:150}],next_cursor:null});await new Promise(resolve=>setImmediate(resolve));assert.equal(f.index.search('sales','hys'),null);
 }
});
test('revocar ganancias retira porcentajes parciales pero conserva el catálogo',async()=>{
 const f=fixture(async url=>{
  if(url.includes('/search-profit')){
   if(url.includes('after=NEXT'))throw Object.assign(Error('Denied'),{status:403});
   return{rows:[{id:'1',ganancia_porcentaje:150}],next_cursor:'NEXT'};
  }
  return{rows:[row(1,{stock:7})],next_cursor:null,can_preload_profit:true};
 });
 await f.index.ensure('sales');await new Promise(resolve=>setImmediate(resolve));const p=f.index.search('sales','hys').rows[0];assert.equal(p.stock,7);assert(!Object.hasOwn(p,'ganancia_porcentaje'));
});
test('una renovación cancela el cálculo anterior y carga las ganancias de la copia nueva',async()=>{
 const pending=[];let batch=0;
 const f=fixture(async url=>url.includes('/search-profit')?new Promise(resolve=>pending.push(resolve)):{rows:[row(++batch)],next_cursor:null,can_preload_profit:true});
 await f.index.ensure('sales');await f.index.ensure('sales',{force:true});assert.equal(pending.length,2);
 pending[0]({rows:[{id:'1',ganancia_porcentaje:999}],next_cursor:null});pending[1]({rows:[{id:'2',ganancia_porcentaje:50}],next_cursor:null});await new Promise(resolve=>setImmediate(resolve));
 const p=f.index.search('sales','hys').rows[0];assert.equal(p.id,'2');assert.equal(p.ganancia_porcentaje,50);
});
test('costo y ganancia comparten la fase sin bloquear el catálogo ni añadir una petición',async()=>{
 const calls=[];let resolve;
 const f=fixture(async url=>{calls.push(url);return url.includes('/search-profit')?new Promise(r=>resolve=r):{rows:[row(1,{stock:7})],next_cursor:null,can_preload_profit:true,can_preload_cost:true};});
 await f.index.ensure('sales');assert.equal(calls.length,2);assert.equal(f.index.search('sales','hys').rows[0].costo_compra,undefined);
 resolve({rows:[{id:'1',ganancia_porcentaje:150,costo_compra:2}],next_cursor:null,financial_view:'both'});await new Promise(r=>setImmediate(r));
 const p=f.index.search('sales','hys').rows[0];assert.equal(p.costo_compra,2);assert.equal(p.ganancia_porcentaje,150);assert.equal(calls.length,2);
});
test('permiso de costo carga cero y decimales sin copiar una ganancia no autorizada',async()=>{
 const f=fixture(async url=>url.includes('/search-profit')?{rows:[{id:'1',costo_compra:0,ganancia_porcentaje:999},{id:'2',costo_compra:'3.05'}],next_cursor:null,financial_view:'cost'}:{rows:[row(1),row(2)],next_cursor:null,can_preload_cost:true});
 await f.index.ensure('sales');await new Promise(r=>setImmediate(r));const rows=f.index.search('sales','hys').rows;
 assert.equal(rows[0].costo_compra,0);assert.equal(rows[1].costo_compra,3.05);assert(!Object.hasOwn(rows[0],'ganancia_porcentaje'));
});
test('revocar costo entre páginas retira los costos parciales conservando la ganancia autorizada',async()=>{
 const f=fixture(async url=>{
  if(url.includes('/search-profit'))return url.includes('after=NEXT')?{rows:[{id:'2',ganancia_porcentaje:50}],next_cursor:null,financial_view:'profit'}:{rows:[{id:'1',costo_compra:2,ganancia_porcentaje:150}],next_cursor:'NEXT',financial_view:'both'};
  return {rows:[row(1),row(2)],next_cursor:null,can_preload_cost:true,can_preload_profit:true};
 });
 await f.index.ensure('sales');await new Promise(r=>setImmediate(r));const rows=f.index.search('sales','hys').rows;
 assert(rows.every(p=>!Object.hasOwn(p,'costo_compra')));assert.equal(rows[0].ganancia_porcentaje,150);assert.equal(rows[1].ganancia_porcentaje,50);
});
