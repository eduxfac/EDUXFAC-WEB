import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
function fixture(){
 const elements=Object.fromEntries(['paSearch','paRows','paListWrap','paListHint','paResultFoot','paResultCount','paSearchMore'].map(id=>{
  const classes=new Set();return [id,{value:'',innerHTML:'',textContent:'',classList:{add:c=>classes.add(c),remove:c=>classes.delete(c),contains:c=>classes.has(c)}}];
 }));
 const calls=[],timers=[];
 const context=vm.createContext({warmQuickProductCatalog(){},previewQuickAdminProducts(){},masterProducts:[],state:{branchId:'A',token:'SESSION-A'},$:id=>elements[id],api:url=>new Promise((resolve,reject)=>calls.push({url,resolve,reject})),esc:s=>s??'',money:n=>'S/ '+n,document:{querySelectorAll:()=>[]},window:{},clearTimeout(){},setTimeout:fn=>{timers.push(fn);return timers.length;}});
 const start=html.includes('let adminProductSearchRequest=')?html.indexOf('let adminProductSearchRequest='):html.indexOf('async function loadAdminProducts()');
 vm.runInContext(html.slice(start,html.indexOf('async function toggleProductStatus',start)),context);
 return {context,elements,calls,timers,load:term=>{elements.paSearch.value=term;return vm.runInContext('loadAdminProducts()',context);},rows:()=>elements.paRows.innerHTML,products:()=>vm.runInContext('masterProducts.map(p=>p.nombre).join(",")',context)};
}
const product=name=>[{id:name,codigo_interno:'DEMO',nombre:name,stock:2,precio:3,stock_minimo:1,activo:true}];
const page=(start,count)=>Array.from({length:count},(_,i)=>product('SH HYS '+(start+i))[0]);
test('35 coincidencias se muestran completas en dos páginas, con contador y sin duplicados',async()=>{
 const f=fixture(),first=f.load('sh hys');
 assert.match(f.calls[0].url,/limit=31&offset=0/);
 f.calls[0].resolve(page(1,31));await first;
 assert.equal(f.elements.paResultCount.textContent,'Mostrando 30 coincidencia(s)');
 assert(!f.elements.paSearchMore.classList.contains('hidden'));
 const more=vm.runInContext('loadMoreAdminProducts()',f.context);
 assert.match(f.calls[1].url,/limit=31&offset=30/);
 assert.equal(f.elements.paSearchMore.disabled,true);
 await vm.runInContext('loadMoreAdminProducts()',f.context);assert.equal(f.calls.length,2);
 f.calls[1].resolve(page(31,5));await more;
 assert.equal(f.elements.paResultCount.textContent,'Mostrando 35 coincidencia(s)');
 assert.equal(vm.runInContext('new Set(masterProducts.map(p=>p.id)).size',f.context),35);
 assert.match(f.rows(),/SH HYS 35/);assert(f.elements.paSearchMore.classList.contains('hidden'));
});
test('cambiar búsqueda invalida una página pendiente y reinicia el contador',async()=>{
 const f=fixture(),first=f.load('sh hys');f.calls[0].resolve(page(1,31));await first;
 const more=vm.runInContext('loadMoreAdminProducts()',f.context),next=f.load('isana');
 assert(f.elements.paResultFoot.classList.contains('hidden'));
 f.calls[2].resolve(product('ISANA'));await next;f.calls[1].resolve(page(31,5));await more;
 assert.equal(f.products(),'ISANA');assert.equal(f.elements.paResultCount.textContent,'Mostrando 1 coincidencia(s)');
 assert.match(f.calls[2].url,/offset=0/);
});
test('un error al continuar conserva resultados y permite reintentar la misma página',async()=>{
 const f=fixture(),first=f.load('sh hys');f.calls[0].resolve(page(1,31));await first;
 const more=vm.runInContext('loadMoreAdminProducts()',f.context);
 f.calls[1].reject(Error('Sin conexión'));await assert.rejects(more,/Sin conexión/);
 assert.equal(f.elements.paSearchMore.disabled,false);assert.equal(vm.runInContext('masterProducts.length',f.context),30);
 const retry=vm.runInContext('loadMoreAdminProducts()',f.context);assert.match(f.calls[2].url,/offset=30/);
 f.calls[2].resolve(page(31,5));await retry;assert.match(f.rows(),/SH HYS 35/);
});
test('no continúa resultados de otra sucursal o sesión; cero resultados oculta el botón',async()=>{
 for(const [key,value] of [['branchId','B'],['token','SESSION-B']]){
  const f=fixture(),first=f.load('sh hys');f.calls[0].resolve(page(1,31));await first;
  f.context.state[key]=value;await vm.runInContext('loadMoreAdminProducts()',f.context);assert.equal(f.calls.length,1);
 }
 const f=fixture(),empty=f.load('vacío');f.calls[0].resolve([]);await empty;
 assert.equal(f.elements.paResultCount.textContent,'Mostrando 0 coincidencia(s)');assert(f.elements.paSearchMore.classList.contains('hidden'));
});
test('la respuesta lenta de «i» no sustituye la búsqueda actual «isana»',async()=>{
 const f=fixture(),old=f.load('i'),current=f.load('isana');
 f.calls[1].resolve(product('TALCO ISANA'));await current;
 f.calls[0].resolve(product('ABRILAR'));await old;
 assert.match(f.rows(),/TALCO ISANA/);assert.doesNotMatch(f.rows(),/ABRILAR/);assert.equal(f.products(),'TALCO ISANA');
});
test('borrar la búsqueda impide que una respuesta pendiente vuelva a mostrar productos',async()=>{
 const f=fixture(),old=f.load('i');await f.load('');f.calls[0].resolve(product('ABRILAR'));await old;
 assert.equal(f.rows(),'');assert.equal(f.products(),'');assert(f.elements.paListWrap.classList.contains('hidden'));
});
test('cambiar texto antes del siguiente debounce descarta la respuesta anterior',async()=>{
 const f=fixture(),old=f.load('i');f.elements.paSearch.value='isana';f.calls[0].resolve(product('ABRILAR'));await old;
 assert.equal(f.rows(),'');assert.equal(f.products(),'');
});
test('respuestas de otra sucursal o sesión no se muestran',async()=>{
 for(const [key,value] of [['branchId','B'],['token','SESSION-B']]){
  const f=fixture(),old=f.load('isana');f.context.state[key]=value;f.calls[0].resolve(product('OTRA SUCURSAL'));await old;assert.equal(f.rows(),'');assert.equal(f.products(),'');
 }
});
test('la consulta más reciente gana aunque se repita el mismo texto',async()=>{
 const f=fixture(),old=f.load('isana'),current=f.load('isana');
 f.calls[1].resolve(product('ISANA STOCK ACTUAL'));await current;f.calls[0].resolve(product('ISANA STOCK ANTIGUO'));await old;
 assert.match(f.rows(),/ISANA STOCK ACTUAL/);assert.doesNotMatch(f.rows(),/ANTIGUO/);
});
test('un error tardío de una búsqueda anterior no altera la búsqueda vigente',async()=>{
 const f=fixture(),old=f.load('i');const caught=old.catch(e=>e),current=f.load('isana');
 f.calls[1].resolve(product('TALCO ISANA'));await current;f.calls[0].reject(Error('Error de consulta anterior'));assert.equal(await caught,undefined);assert.match(f.rows(),/TALCO ISANA/);
});
test('al escribir se retiran inmediatamente las filas anteriores y no reaparecen durante el debounce',async()=>{
 const f=fixture(),loaded=f.load('i');f.calls[0].resolve(product('ABRILAR'));await loaded;
 const old=f.load('i');f.elements.paSearch.value='isana';vm.runInContext('scheduleAdminProductSearch()',f.context);
 assert.equal(f.rows(),'');assert.equal(f.products(),'');assert(f.elements.paListWrap.classList.contains('hidden'));assert.match(f.elements.paListHint.textContent,/Buscando/);
 f.elements.paSearch.value='i';vm.runInContext('scheduleAdminProductSearch()',f.context);f.calls[1].resolve(product('RESULTADO ANTIGUO'));await old;assert.equal(f.rows(),'');
});
test('un fallo de la búsqueda vigente muestra el error sin dejar filas anteriores para editar',async()=>{
 const f=fixture();f.elements.paSearch.value='isana';vm.runInContext('scheduleAdminProductSearch()',f.context);
 const current=f.timers[0]();f.calls[0].reject(Error('No se pudo conectar'));await current;
 assert.equal(f.rows(),'');assert.equal(f.products(),'');assert.match(f.elements.paListHint.textContent,/No se pudo conectar/);
});
