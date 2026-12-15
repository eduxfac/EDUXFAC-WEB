import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
function fixture(){
 const elements=Object.fromEntries(['paSearch','paRows','paListWrap','paListHint'].map(id=>{
  const classes=new Set();return [id,{value:'',innerHTML:'',textContent:'',classList:{add:c=>classes.add(c),remove:c=>classes.delete(c),contains:c=>classes.has(c)}}];
 }));
 const calls=[],timers=[];
 const context=vm.createContext({masterProducts:[],state:{branchId:'A',token:'SESSION-A'},$:id=>elements[id],api:url=>new Promise((resolve,reject)=>calls.push({url,resolve,reject})),esc:s=>s??'',money:n=>'S/ '+n,document:{querySelectorAll:()=>[]},window:{},clearTimeout(){},setTimeout:fn=>{timers.push(fn);return timers.length;}});
 const start=html.includes('let adminProductSearchRequest=')?html.indexOf('let adminProductSearchRequest='):html.indexOf('async function loadAdminProducts()');
 vm.runInContext(html.slice(start,html.indexOf('async function toggleProductStatus',start)),context);
 return {context,elements,calls,timers,load:term=>{elements.paSearch.value=term;return vm.runInContext('loadAdminProducts()',context);},rows:()=>elements.paRows.innerHTML,products:()=>vm.runInContext('masterProducts.map(p=>p.nombre).join(",")',context)};
}
const product=name=>[{id:name,codigo_interno:'DEMO',nombre:name,stock:2,precio:3,stock_minimo:1,activo:true}];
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
