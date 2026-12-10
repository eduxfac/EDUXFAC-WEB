import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const html=readFileSync(process.env.EDUXFAC_PURCHASE_HTML||new URL('../public/index.html',import.meta.url),'utf8');
const first={id:'A',nombre:'Anterior',codigo_barras:'7750000000001',stock:10};
const scanned={id:'B',nombre:'Escaneado',codigo_barras:'7750000000002',stock:20};
function ui(){
 const elements=new Map(),pending=[],timers=new Map();let timerId=0;
 const c={state:{branchId:'LOCAL'},esc:String,money:n=>String(n),stockHtml:String,
  setTimeout(fn){timers.set(++timerId,fn);return timerId},clearTimeout(id){timers.delete(id)},
  api:url=>new Promise((resolve,reject)=>pending.push({url,resolve,reject}))};
 c.$=id=>{
  if(!elements.has(id)){
   const classes=new Set(['hidden']);
   elements.set(id,{value:'',textContent:'',innerHTML:'',classList:{add:s=>classes.add(s),remove:s=>classes.delete(s),contains:s=>classes.has(s)},
    replaceChildren(){this.innerHTML=''},
    querySelectorAll(selector){return selector==='[data-buy-result]'?[...this.innerHTML.matchAll(/data-buy-result="(\d+)"/g)].map(m=>({dataset:{buyResult:m[1]}})):[]}});
  }
  return elements.get(id);
 };
 const box=c.$('buySearchResults');let buttons=[];
 const find=box.querySelectorAll.bind(box);box.querySelectorAll=selector=>{buttons=find(selector);return buttons};
 vm.createContext(c);
 vm.runInContext('let purchaseItems=[],purchaseSearchResults=[],purchaseSearchTimer=null;\n'+html.slice(html.indexOf('function purchaseLineTotal('),html.indexOf('let purchaseHistoryData=')),c);
 const enter=()=>c.handlePurchaseSearchKeydown({key:'Enter',preventDefault(){}});
 const type=q=>{c.$('buySearch').value=q;c.schedulePurchaseSearch()};
 return {c,pending,timers,enter,type,buttons:()=>buttons,items:()=>vm.runInContext('purchaseItems',c),results:()=>vm.runInContext('purchaseSearchResults',c)};
}
test('Primer escaneo seguido de Enter espera el código nuevo y conserva la cantidad anterior',async()=>{
 const f=ui();f.type('Anterior');const previous=f.c.searchPurchaseProducts();f.pending.shift().resolve([first]);await previous;
 f.buttons()[0].onclick();f.items()[0].cantidad=5;
 f.type(scanned.codigo_barras);assert.equal(f.results().length,0);
 const adding=f.enter();assert.equal(f.pending.length,1);assert.match(f.pending[0].url,/q=7750000000002$/);
 assert.equal(f.items()[0].cantidad,5);assert.equal(f.c.$('buySearch').value,scanned.codigo_barras);assert.equal(f.timers.size,0);
 f.pending.shift().resolve([scanned]);await adding;
 assert.equal(f.items().length,2);assert.equal(f.items()[0].cantidad,5);assert.equal(f.items()[1].producto_id,'B');assert.equal(f.items()[1].cantidad,1);
 assert.equal(f.c.$('buySearch').value,'');assert.equal(f.results().length,0);
 await f.enter();assert.equal(f.items()[0].cantidad,5);assert.equal(f.pending.length,0);
});
test('La búsqueda nueva elimina inmediatamente resultados viejos y bloquea sus botones',async()=>{
 const f=ui();f.c.addProductToPurchase(first);f.items()[0].cantidad=5;
 f.type('Anterior');const search=f.c.searchPurchaseProducts();f.pending.shift().resolve([first]);await search;
 const stale=f.buttons()[0];f.type(scanned.codigo_barras);stale.onclick();
 assert.equal(f.items()[0].cantidad,5);assert.equal(f.results().length,0);assert.equal(f.c.$('buySearchResults').innerHTML,'');
 assert(f.c.$('buySearchResults').classList.contains('hidden'));
});
test('Respuesta lenta anterior no reemplaza el escaneo ni vuelve a mostrar productos anteriores',async()=>{
 const f=ui();f.type('Anterior');const old=f.c.searchPurchaseProducts(),oldRequest=f.pending.shift();
 f.type(scanned.codigo_barras);const enter=f.enter(),current=f.pending.shift();
 current.resolve([scanned]);await enter;oldRequest.resolve([first]);await old;
 assert.equal(f.items().length,1);assert.equal(f.items()[0].producto_id,'B');assert.equal(f.results().length,0);
 assert(f.c.$('buySearchResults').classList.contains('hidden'));
});
test('Dos Enter mientras carga agregan una sola vez y priorizan el código de barras exacto',async()=>{
 const f=ui();f.type(scanned.codigo_barras);const a=f.enter(),r1=f.pending.shift(),b=f.enter(),r2=f.pending.shift();
 r2.resolve([first,scanned]);await b;r1.resolve([first,scanned]);await a;
 assert.equal(f.items().length,1);assert.equal(f.items()[0].producto_id,'B');assert.equal(f.items()[0].cantidad,1);
});
test('Cambio de sucursal, limpieza y error no agregan resultados de otra búsqueda',async()=>{
 for(const action of ['branch','clear','error']){
  const f=ui();f.type(scanned.codigo_barras);const entering=f.enter(),request=f.pending.shift();
  if(action==='branch')f.c.state.branchId='OTRO';else if(action==='clear')f.type('');
  if(action==='error')request.reject(Error('Sin conexión'));else request.resolve([scanned]);
  await entering;assert.equal(f.items().length,0);assert.equal(f.results().length,0);
 }
});
test('Buscar por nombre con Enter y seleccionar por clic conservan la cantidad elegida de otros productos',async()=>{
 const f=ui();f.c.addProductToPurchase(first);f.items()[0].cantidad=5;
 f.type('Escaneado');const searching=f.c.searchPurchaseProducts();f.pending.shift().resolve([scanned]);await searching;f.buttons()[0].onclick();
 assert.equal(f.items()[0].cantidad,5);assert.equal(f.items()[1].producto_id,'B');
 f.type('Otro');const entering=f.enter();f.pending.shift().resolve([{id:'C',nombre:'Otro'}]);await entering;
 assert.equal(f.items()[0].cantidad,5);assert.equal(f.items()[2].producto_id,'C');
});
