import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFileSync} from 'node:fs';
const html=readFileSync(process.env.EDUXFAC_SEARCH_HTML||new URL('../public/index.html',import.meta.url),'utf8');
function ui(api){
 let now=100000,timerId=0;const timers=new Map();
 const elements=new Map(),context={state:{products:[],branchId:'A',token:'session-A'},api,document:{querySelectorAll:()=>[]},esc:String,money:x=>String(x),stockHtml:String,rememberProducts(){},add(){},saleProductExpiryHtml:()=>"",AbortController,Date:class extends Date{static now(){return now;}},setTimeout:(fn,ms)=>{timers.set(++timerId,{fn,ms});return timerId;},clearTimeout:id=>timers.delete(id)};
 context.$=id=>{if(!elements.has(id)){const classes=new Set();elements.set(id,{value:'',innerHTML:'',textContent:'',firstElementChild:{textContent:''},classList:{add:x=>classes.add(x),remove:x=>classes.delete(x),toggle:(x,v)=>v?classes.add(x):classes.delete(x),contains:x=>classes.has(x)}});}return elements.get(id);};
 vm.createContext(context);vm.runInContext('let saleSearchRequest=0,saleSearchTimer=null,saleSearchHasMore=false,saleSearchLoading=false,saleSearchOffset=0,saleSearchTerm="",saleSearchBranch=null;\n'+html.slice(html.indexOf('function renderProducts(){'),html.indexOf('let inventoryAllRows=[];')),context);
 return {c:context,el:context.$,advance:ms=>now+=ms,timers,flush:async()=>{const pending=[...timers.values()];timers.clear();for(const x of pending)await x.fn();}};
}
const rows=(start,count)=>Array.from({length:count},(_,i)=>({id:String(start+i),nombre:'APRONAX '+(start+i),codigo_interno:'P'+(start+i)}));
test('Frontend: placeholder exacto y scripts compilan',()=>{
 assert.match(html,/placeholder="Buscar por nombre, principio activo, código interno o código de barras\.\.\."/);
 for(const m of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi))if(m[1].trim())new vm.Script(m[1]);
});
test('Frontend: muestra los 30 resultados y luego todas las páginas',async()=>{
 const urls=[];const f=ui(async url=>{urls.push(url);const n=Number(new URL('http://local'+url).searchParams.get('offset'));return n===0?rows(0,30):rows(30,15);});
 f.el('search').value='NAPROXENO';await f.c.loadProducts();assert.equal((f.el('productRows').innerHTML.match(/data-row-add=/g)||[]).length,30);
 assert.equal(f.el('saleSearchMore').classList.contains('hidden'),false);
 await f.c.loadMoreSalesProducts();assert.equal(f.c.state.products.length,45);assert.equal((f.el('productRows').innerHTML.match(/data-row-add=/g)||[]).length,45);
 assert.equal(f.el('saleSearchMore').classList.contains('hidden'),true);assert.match(urls[0],/search_scope=ventas/);assert.match(urls[1],/offset=30/);
});
test('Frontend: respuesta obsoleta de término anterior se descarta',async()=>{
 let resolve;const f=ui(()=>new Promise(r=>resolve=r));f.el('search').value='NAPRO';const p=f.c.loadProducts();f.el('search').value='OTRO';resolve(rows(0,2));await p;assert.equal(f.c.state.products.length,0);
});
test('Frontend: cambiar sucursal descarta respuesta anterior',async()=>{
 let resolve;const f=ui(()=>new Promise(r=>resolve=r));f.el('search').value='NAPRO';const p=f.c.loadProducts();f.c.state.branchId='B';resolve(rows(0,2));await p;assert.equal(f.c.state.products.length,0);
});
test('Frontend: doble clic no duplica requests ni productos',async()=>{
 let n=0,resolve;const f=ui(async()=>{n++;if(n===1)return rows(0,30);return new Promise(r=>resolve=r);});
 f.el('search').value='NAPRO';await f.c.loadProducts();const p=f.c.loadMoreSalesProducts();await f.c.loadMoreSalesProducts();assert.equal(n,2);resolve(rows(25,10));await p;assert.equal(f.c.state.products.length,35);
});
test('Frontend: limpiar elimina resultados y botón; errores visibles sin perder páginas previas',async()=>{
 let n=0;const f=ui(async()=>{if(++n===1)return rows(0,30);throw Error('Error ficticio visible');});
 f.el('search').value='NAPRO';await f.c.loadProducts();await assert.rejects(f.c.loadMoreSalesProducts(),/Error ficticio/);assert.equal(f.c.state.products.length,30);assert.match(f.el('saleStatus').textContent,/Error ficticio/);
 f.el('search').value='';await f.c.loadProducts();assert.equal(f.el('productRows').innerHTML,'');assert.equal(f.el('saleSearchMore').classList.contains('hidden'),true);
});

test('Frontend: una búsqueda nueva cancela la anterior y solo muestra los resultados actuales',async()=>{
 let firstSignal,rejectFirst;
 const f=ui((url,options)=>{
  if(url.includes('q=PRIMERO')){firstSignal=options.signal;return new Promise((resolve,reject)=>{rejectFirst=reject;});}
  return Promise.resolve(rows(100,1));
 });
 f.el('search').value='PRIMERO';const first=f.c.loadProducts();
 f.el('search').value='SEGUNDO';await f.c.loadProducts();
 assert.equal(firstSignal.aborted,true);
 rejectFirst(new Error('La operación fue cancelada'));await first;
 assert.equal(f.c.state.products[0].id,'100');
 assert.doesNotMatch(f.el('saleStatus').textContent,/cancelada/);
});

test('Frontend: limpiar cancela una consulta pendiente',async()=>{
 let signal,rejectPending;
 const f=ui((url,options)=>{signal=options.signal;return new Promise((resolve,reject)=>{rejectPending=reject;});});
 f.el('search').value='PENDIENTE';const pending=f.c.loadProducts();
 f.el('search').value='';await f.c.loadProducts();
 assert.equal(signal.aborted,true);rejectPending(Error('Cancelada'));await pending;
 assert.equal(f.c.state.products.length,0);assert.equal(f.el('productRows').innerHTML,'');
});

test('Borrar una letra recupera la búsqueda exacta reciente sin consultar ni esperar',async()=>{
 const calls=[];const f=ui(async url=>{calls.push(url);return rows(url.includes('q=aceite&')?20:10,1);});
 f.el('search').value='aceit';await f.c.loadProducts();
 f.el('search').value='aceite';f.c.scheduleSalesProductSearch();await f.flush();
 assert.equal(calls.length,2);assert.equal(f.c.state.products[0].id,'20');
 f.el('search').value='aceit';f.c.scheduleSalesProductSearch();
 assert.equal(calls.length,2);assert.equal(f.timers.size,0);assert.equal(f.c.state.products[0].id,'10');
});

test('Una búsqueda más amplia no guardada mantiene la lista y consulta otras coincidencias',async()=>{
 let resolve,calls=0;const f=ui(()=>++calls===1?Promise.resolve(rows(10,1)):new Promise(r=>resolve=r));
 f.el('search').value='aceite';await f.c.loadProducts();const previous=f.el('productRows').innerHTML;
 f.el('search').value='aceit';const pending=f.c.loadProducts(null,undefined,{reuseCache:true});
 assert.equal(calls,2);assert.equal(f.el('productRows').innerHTML,previous);
 assert.match(f.el('saleResultFoot').firstElementChild.textContent,/Actualizando/);
 resolve(rows(10,2));await pending;assert.equal(f.c.state.products.length,2);
});

test('Las búsquedas guardadas caducan sin prolongarse con cada uso',async()=>{
 let calls=0;const f=ui(async()=>rows(++calls*10,1));
 f.el('search').value='aceit';await f.c.loadProducts();
 f.advance(14999);await f.c.loadProducts(null,undefined,{reuseCache:true});assert.equal(calls,1);
 f.advance(1);await f.c.loadProducts(null,undefined,{reuseCache:true});assert.equal(calls,2);assert.equal(f.c.state.products[0].id,'20');
});

test('No mezcla resultados guardados de otra sucursal o sesión ni acepta respuestas de sesión anterior',async()=>{
 let calls=0,resolve;const f=ui(()=>++calls<3?Promise.resolve(rows(calls*10,1)):new Promise(r=>resolve=r));
 f.el('search').value='aceit';await f.c.loadProducts();
 f.c.state.branchId='B';await f.c.loadProducts(null,undefined,{reuseCache:true});assert.equal(calls,2);assert.equal(f.c.state.products[0].id,'20');
 f.c.state.token='session-B';const pending=f.c.loadProducts(null,undefined,{reuseCache:true});assert.equal(f.c.state.products.length,0);
 f.c.state.token='session-C';resolve(rows(30,1));await pending;assert.equal(f.c.state.products.length,0);
});

test('El historial conserva páginas y offset sin renovar la antigüedad de la primera página',async()=>{
 let calls=0;const f=ui(async url=>{calls++;return rows(Number(new URL('http://local'+url).searchParams.get('offset')),30);});
 f.el('search').value='aceit';await f.c.loadProducts();f.advance(14000);await f.c.loadMoreSalesProducts();
 assert.equal(f.c.state.products.length,60);await f.c.loadProducts(null,undefined,{reuseCache:true});assert.equal(calls,2);
 await f.c.loadMoreSalesProducts();assert.equal(f.c.state.products.length,90);assert.equal(calls,3);
 f.advance(1000);await f.c.loadProducts(null,undefined,{reuseCache:true});assert.equal(calls,4);assert.equal(f.c.state.products.length,30);
});

test('Actualizar datos fuerza lectura nueva y limita el historial a cuarenta búsquedas',async()=>{
 let calls=0;const f=ui(async()=>rows(++calls,1));
 for(let i=0;i<45;i++){f.el('search').value='term'+i;await f.c.loadProducts(null,undefined,{reuseCache:true});}
 assert.equal(vm.runInContext('saleSearchCache.size',f.c),40);
 f.el('search').value='term0';await f.c.loadProducts(null,undefined,{reuseCache:true});assert.equal(calls,46);
 await f.c.loadProducts();assert.equal(calls,47);assert.equal(vm.runInContext('saleSearchCache.size',f.c),1);
 f.c.invalidateSalesSearchCache();await f.c.loadProducts(null,undefined,{reuseCache:true});assert.equal(calls,48);
});

test('Borrar todo limpia de inmediato; escribir rápido solo consulta el último texto',async()=>{
 let calls=0;const f=ui(async()=>{calls++;return rows(10,1);});
 f.el('search').value='aceite';await f.c.loadProducts();
 for(const term of ['p','pa','pan']){f.el('search').value=term;f.c.scheduleSalesProductSearch();}
 assert.equal(f.timers.size,1);assert.equal([...f.timers.values()][0].ms,180);await f.flush();assert.equal(calls,2);
 f.el('search').value='';f.c.scheduleSalesProductSearch();assert.equal(f.c.state.products.length,0);assert.equal(f.el('productRows').innerHTML,'');assert.equal(f.timers.size,0);
});

test('Una operación que guarda datos invalida el historial; permisos denegados limpian resultados',async()=>{
 const f=ui(async()=>rows(10,1));f.el('search').value='aceit';await f.c.loadProducts();
 f.c.fetch=async()=>({ok:true,json:async()=>({saved:true})});f.c.window={};
 vm.runInContext(html.match(/^async function api\(url,opts=\{\}\).*$/m)[0],f.c);
 await f.c.api('/api/purchases',{method:'POST',body:'{}'});assert.equal(vm.runInContext('saleSearchCache.size',f.c),0);
 f.c.api=async()=>{throw Object.assign(Error('Sin permiso'),{status:403});};
 await assert.rejects(f.c.loadProducts(),/Sin permiso/);assert.equal(f.c.state.products.length,0);assert.equal(vm.runInContext('saleSearchCache.size',f.c),0);
});

test('Una consulta iniciada antes de guardar no repone resultados anteriores ni el historial',async()=>{
 let resolve;const f=ui(()=>new Promise(r=>resolve=r));
 f.el('search').value='aceit';const pending=f.c.loadProducts(null,undefined,{reuseCache:true});
 f.c.invalidateSalesSearchCache();resolve(rows(10,1));await pending;
 assert.equal(f.c.state.products.length,0);assert.equal(vm.runInContext('saleSearchCache.size',f.c),0);
});

test('Una búsqueda muy grande guarda solo la primera página y permite continuar sin saltos',async()=>{
 const offsets=[];const f=ui(async url=>{const offset=Number(new URL('http://local'+url).searchParams.get('offset'));offsets.push(offset);return rows(offset,30);});
 f.el('search').value='aceit';await f.c.loadProducts();
 for(let i=0;i<5;i++)await f.c.loadMoreSalesProducts();assert.equal(f.c.state.products.length,180);
 await f.c.loadProducts(null,undefined,{reuseCache:true});assert.equal(f.c.state.products.length,30);assert.equal(offsets.length,6);
 await f.c.loadMoreSalesProducts();assert.equal(offsets.at(-1),30);assert.equal(f.c.state.products.length,60);
});
