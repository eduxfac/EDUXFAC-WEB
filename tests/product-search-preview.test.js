import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
const indexSource=readFileSync(new URL('../public/product-search-index.js',import.meta.url),'utf8');
const identity={id:'ID-A',nombre:'SH HYS DEMO',codigo_interno:'DEMO',activo:true};
function fixture(){
 const elements=new Map(),requests=[],timers=new Map(),added=[];let timerId=0,time=0;
 class Clock extends Date{static now(){return time;}}
 const element=id=>{
  if(!elements.has(id)){
   const classes=new Set(id==='sales'?['active']:[]);
   elements.set(id,{value:'',innerHTML:'',textContent:'',disabled:false,firstElementChild:{textContent:''},classList:{add:c=>classes.add(c),remove:c=>classes.delete(c),toggle:(c,on)=>on?classes.add(c):classes.delete(c),contains:c=>classes.has(c)}});
  }
  return elements.get(id);
 };
 const state={token:'SESSION',branchId:'BRANCH',permissions:{sales:{ver:true},productsAdmin:{ver:true}},products:[],productCache:new Map()};
 const c=vm.createContext({Date:Clock,AbortController,window:{},state,$:element,masterProducts:[],adminProductSearchLoading:false,
  saleSearchTimer:null,saleSearchRequest:0,saleSearchHasMore:false,saleSearchLoading:false,saleSearchOffset:0,saleSearchTerm:'',saleSearchBranch:null,
  api:url=>new Promise((resolve,reject)=>requests.push({url,resolve,reject})),
  esc:value=>String(value??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;'),money:n=>'S/ '+Number(n||0).toFixed(2),stockHtml:n=>String(n),
  rememberProducts:rows=>rows.forEach(p=>state.productCache.set(p.id,p)),add:async id=>added.push(state.productCache.get(id)),
  document:{visibilityState:'visible',addEventListener(){},querySelectorAll:()=>[]},setInterval(){},
  setTimeout:fn=>{const id=++timerId;timers.set(id,fn);return id;},clearTimeout:id=>timers.delete(id)
 });
 vm.runInContext(indexSource,c);vm.runInContext(html.slice(html.indexOf('function saleProductExpiryHtml('),html.indexOf('let inventoryAllRows=')),c);
 vm.runInContext(html.slice(html.indexOf('function resetSaleSearch(){'),html.indexOf('function focusSalesSearchIfReady(){')),c);
 const warm=async(rows=[identity],extra={})=>{
  const ready=vm.runInContext('quickProductSearch.ensure("sales")',c);await Promise.resolve();
  requests.at(-1).resolve({rows,next_cursor:null,...extra});await ready;
 };
 return {c,state,requests,timers,added,element,warm,advance:ms=>time+=ms,run:code=>vm.runInContext(code,c)};
}
async function search(f,term,rows){
 f.element('search').value=term;const pending=f.run('loadProducts()');
 f.requests.at(-1).resolve(rows);await pending;
}
test('costo aparece en su columna con la ganancia, después de la fase inicial',async()=>{
 const f=fixture();await f.warm([{...identity,stock:7,precio:5,fecha_vencimiento:null}],{can_preload_cost:true,can_preload_profit:true});
 f.run('previewQuickSalesProducts();renderProducts()');assert.match(f.element('productRows').innerHTML,/<td class="price-stack">—<\/td><td class="price-stack">/);
 assert.match(f.element('productRows').innerHTML,/Verificando datos/);
 f.requests.find(r=>r.url.includes('/search-profit')).resolve({rows:[{id:'ID-A',costo_compra:2,ganancia_porcentaje:150}],next_cursor:null,financial_view:'both'});await new Promise(r=>setImmediate(r));
 assert.match(f.element('productRows').innerHTML,/<td class="price-stack"><b>S\/ 2.00<\/b><\/td><td class="price-stack"><b class="sale-search-price"[^>]*>S\/ 5.00/);
 assert.match(f.element('productRows').innerHTML,/150\.0%/);assert.equal(f.state.productCache.size,0);
 assert.doesNotMatch(f.element('productRows').innerHTML,/Verificando datos/);assert.match(f.element('productRows').innerHTML,/Sin registro/);
});
test('costo precargado cero se muestra y seleccionar obtiene el costo vigente',async()=>{
 const f=fixture();await f.warm([identity],{can_preload_cost:true});f.run('previewQuickSalesProducts();renderProducts()');
 f.requests.find(r=>r.url.includes('/search-profit')).resolve({rows:[{id:'ID-A',costo_compra:0}],next_cursor:null,financial_view:'cost'});await new Promise(r=>setImmediate(r));
 assert.match(f.element('productRows').innerHTML,/<td class="price-stack"><b>S\/ 0.00<\/b><\/td>/);
 const pending=f.run('selectQuickSaleProduct("ID-A")');assert.equal(f.added.length,0);
 f.requests.at(-1).resolve([{...identity,stock:6,precio:5,costo_compra:3.05}]);await pending;assert.equal(f.added[0].costo_compra,3.05);
});
test('laboratorio y ganancia aparecen en su columna mientras el costo sigue pendiente',async()=>{
 const f=fixture();await f.warm([{...identity,laboratorio:'LAB <DEMO>',stock:7,precio:5,fecha_vencimiento:null}],{can_preload_profit:true});
 f.run('previewQuickSalesProducts();renderProducts()');assert.match(f.element('productRows').innerHTML,/LAB &lt;DEMO>/);
 assert.match(f.element('productRows').innerHTML,/<td class="price-stack">—<\/td><td class="price-stack">/);
 const profit=f.requests.find(r=>r.url.includes('/search-profit'));assert(profit);
 profit.resolve({rows:[{id:'ID-A',ganancia_porcentaje:150,costo_compra:2}],next_cursor:null});await new Promise(resolve=>setImmediate(resolve));
 assert.match(f.element('productRows').innerHTML,/<span class="margin-badge">150\.0%<\/span>/);
 assert.match(f.element('productRows').innerHTML,/<td class="price-stack">—<\/td><td class="price-stack">/);
 assert.equal(f.state.products[0].costo_compra,undefined);assert.equal(f.state.productCache.size,0);
 assert.doesNotMatch(f.element('productRows').innerHTML,/Verificando datos/);
});
test('ganancia cero se muestra y una ganancia sin costo conocido queda pendiente',async()=>{
 const f=fixture();await f.warm([{...identity,stock:0,precio:0,fecha_vencimiento:null}],{can_preload_profit:true});f.run('previewQuickSalesProducts();renderProducts()');
 f.requests.find(r=>r.url.includes('/search-profit')).resolve({rows:[{id:'ID-A',ganancia_porcentaje:0}],next_cursor:null});await new Promise(resolve=>setImmediate(resolve));assert.match(f.element('productRows').innerHTML,/0\.0%/);
 assert.doesNotMatch(f.element('productRows').innerHTML,/Verificando datos/);
 const unknown=fixture();await unknown.warm([{...identity,stock:0,precio:0,fecha_vencimiento:null}],{can_preload_profit:true});unknown.run('previewQuickSalesProducts();renderProducts()');
 unknown.requests.find(r=>r.url.includes('/search-profit')).resolve({rows:[{id:'ID-A',ganancia_porcentaje:null}],next_cursor:null});await new Promise(resolve=>setImmediate(resolve));assert.doesNotMatch(unknown.element('productRows').innerHTML,/0\.0%/);
 assert.doesNotMatch(unknown.element('productRows').innerHTML,/Verificando datos/);
});
test('fecha de vencimiento y color aparecen desde la precarga junto a stock y precio',async()=>{
 const f=fixture();await f.warm([{...identity,stock:7,precio:19.9,fecha_vencimiento:'2099-05-04'}]);
 const pending=f.run('loadProducts("")');
 assert.match(f.element('productRows').innerHTML,/Vence: <time datetime="2099-05-04">04\/05\/2099<\/time>/);
 assert.match(f.element('productRows').innerHTML,/sale-expiry-blue/);assert.match(f.element('productRows').innerHTML,/S\/ 19.90/);
 f.requests.at(-1).resolve([{...identity,stock:6,precio:20.5,fecha_vencimiento:'2098-02-01'}]);await pending;
 assert.match(f.element('productRows').innerHTML,/01\/02\/2098/);assert.doesNotMatch(f.element('productRows').innerHTML,/04\/05\/2099/);
});
test('sin fecha confirmada muestra Sin registro; fecha desconocida no lo inventa y un vencido conserva su color',async()=>{
 const none=fixture();await none.warm([{...identity,fecha_vencimiento:null}]);none.run('previewQuickSalesProducts();renderProducts()');assert.match(none.element('productRows').innerHTML,/Sin registro/);
 for(const value of [undefined,'2027-02-30','<img src=x>']){
  const unknown=fixture();await unknown.warm([{...identity,fecha_vencimiento:value}]);unknown.run('previewQuickSalesProducts();renderProducts()');
  assert.doesNotMatch(unknown.element('productRows').innerHTML,/Sin registro|<img|2027-02-30/);
 }
 const expired=fixture();await expired.warm([{...identity,fecha_vencimiento:'2000-01-01'}]);expired.run('previewQuickSalesProducts();renderProducts()');
 assert.match(expired.element('productRows').innerHTML,/sale-expiry-expired/);assert.match(expired.element('productRows').innerHTML,/01\/01\/2000/);
});
test('seleccionar confirma el vencimiento vigente en vez de usar el de la precarga',async()=>{
 const f=fixture();await f.warm([{...identity,stock:7,precio:19.9,fecha_vencimiento:'2099-05-04'}]);
 f.element('search').value='hys';f.run('scheduleSalesProductSearch()');
 const pending=f.run('selectQuickSaleProduct("ID-A")');assert.equal(f.added.length,0);
 f.requests.at(-1).resolve([{...identity,stock:4,precio:22,fecha_vencimiento:'2098-02-01'}]);await pending;
 assert.equal(f.added[0].fecha_vencimiento,'2098-02-01');assert.equal(f.added[0].stock,4);
});
test('precio de venta aparece junto al stock desde la precarga, en su columna y antes de la consulta completa',async()=>{
 const f=fixture();await f.warm([{...identity,stock:7,precio:19.9}]);
 const pending=f.run('loadProducts("")');
 assert.match(f.element('productRows').innerHTML,/stock-low[^>]*>7<\/span>/);
 assert.match(f.element('productRows').innerHTML,/<td class="sale-compact-text" title="—">—<\/td><td class="price-stack">—<\/td><td class="price-stack"><b class="sale-search-price"[^>]*>S\/ 19.90<\/b><\/td><td><span class="margin-badge">—<\/span><\/td>/);
 assert.equal(f.state.products[0].__searchPreview,true);assert.equal(f.state.productCache.size,0);
 f.requests.at(-1).resolve([{...identity,stock:6,precio:20.5}]);await pending;
 assert.match(f.element('productRows').innerHTML,/S\/ 20.50/);assert.equal(f.state.products[0].stock,6);
});
test('un precio precargado cero se muestra; uno ausente queda sin precio',async()=>{
 const f=fixture();await f.warm([{...identity,stock:0,precio:0}]);f.run('previewQuickSalesProducts();renderProducts()');
 assert.match(f.element('productRows').innerHTML,/S\/ 0.00/);
 const missing=fixture();await missing.warm([{...identity,stock:0}]);missing.run('previewQuickSalesProducts();renderProducts()');
 assert.doesNotMatch(missing.element('productRows').innerHTML,/S\/ 0.00/);
});
test('al seleccionar no se usa el precio de la instantánea sin verificar el vigente',async()=>{
 const f=fixture();await f.warm([{...identity,stock:7,precio:19.9}]);
 f.element('search').value='hys';f.run('scheduleSalesProductSearch()');assert.match(f.element('productRows').innerHTML,/S\/ 19.90/);
 assert.equal(f.added.length,0);const pending=f.run('selectQuickSaleProduct("ID-A")');assert.equal(f.added.length,0);
 f.requests.at(-1).resolve([{...identity,stock:5,precio:22}]);await pending;
 assert.equal(f.added[0].precio,22);assert.equal(f.added[0].stock,5);assert(!f.added[0].__searchPreview);
});
test('Ventas muestra nombre y stock precargados sin escribir y completa los datos al recibir el catálogo inicial',async()=>{
 const initial=[{...identity,nombre:'3 GEL',stock:11.125},{...identity,id:'ID-B',nombre:'ACEITE',stock:0}],f=fixture();await f.warm(initial);
 const pending=f.run('loadProducts("")');assert.equal(f.element('search').value,'');
 assert.match(f.requests.at(-1).url,/&q=&search_scope=ventas/);
 assert.match(f.element('productRows').innerHTML,/3 GEL/);assert.match(f.element('productRows').innerHTML,/11\.125/);
 assert.match(f.element('productRows').innerHTML,/stock-low[^>]*>0<\/span>/);assert.doesNotMatch(f.element('productRows').innerHTML,/S\/ 0.00/);
 assert.equal(f.element('saleResultsWrap').classList.contains('hidden'),false);
 f.requests.at(-1).resolve(initial.map(p=>({...p,precio:3.5})));await pending;
 assert.match(f.element('productRows').innerHTML,/S\/ 3.50/);assert.doesNotMatch(f.element('productRows').innerHTML,/Verificando/);
});
test('borrar todo restaura el catálogo inicial reciente sin repetir la consulta',async()=>{
 const second={...identity,id:'ID-B',nombre:'ACEITE',stock:0},f=fixture();await f.warm([{...identity,stock:7},second]);
 await search(f,'',[{...identity,precio:19.9,stock:7},{...second,precio:2.5}]);const calls=f.requests.length;
 f.element('search').value='hys';f.run('scheduleSalesProductSearch()');assert.equal(f.state.products.length,1);
 f.element('search').value='';f.run('scheduleSalesProductSearch()');
 assert.equal(f.requests.length,calls);assert.equal(f.state.products.length,2);assert.match(f.element('productRows').innerHTML,/ACEITE/);
 assert.match(f.element('productRows').innerHTML,/S\/ 2.50/);assert.doesNotMatch(f.element('productRows').innerHTML,/Verificando/);
});
test('volver al catálogo tras seleccionar conserva la verificación más reciente de stock y precio',async()=>{
 const f=fixture();await f.warm([{...identity,stock:7}]);await search(f,'',[{...identity,precio:19.9,stock:7}]);
 f.element('search').value='demo';f.run('scheduleSalesProductSearch()');
 const pending=f.run('selectQuickSaleProduct("ID-A")');f.requests.at(-1).resolve([{...identity,precio:22,stock:4}]);await pending;
 const calls=f.requests.length;f.run('resetSaleSearch()');assert.equal(f.element('search').value,'');
 assert.equal(f.requests.length,calls);assert.equal(f.state.products[0].stock,4);assert.match(f.element('productRows').innerHTML,/S\/ 22.00/);
});
test('el catálogo inicial pendiente no aparece en otra sucursal y sin permiso no se consulta',async()=>{
 const f=fixture();await f.warm([{...identity,stock:7}]);const pending=f.run('loadProducts("")'),request=f.requests.at(-1);
 f.state.branchId='OTHER';f.state.products=[];request.resolve([{...identity,precio:19.9,stock:7}]);await pending;
 assert.equal(f.state.products.length,0);
 const denied=fixture();denied.state.permissions.sales.ver=false;await denied.run('loadProducts("")');await Promise.resolve();assert.equal(denied.requests.length,0);
});
test('seleccionar desde nombre y stock precargados verifica los datos vigentes antes de agregar',async()=>{
 const f=fixture();await f.warm([{...identity,stock:7}]);f.run('previewQuickSalesProducts();renderProducts()');
 assert.match(f.element('productRows').innerHTML,/stock-low[^>]*>7<\/span>/);
 const pending=f.run('selectQuickSaleProduct("ID-A")');assert.equal(f.added.length,0);
 f.requests.at(-1).resolve([{...identity,stock:4,precio:22}]);await pending;
 assert.equal(f.added[0].stock,4);assert.equal(f.added[0].precio,22);
});
test('borrar o añadir letras conserva stock y precio y evita repetir consultas para una lista completa reciente',async()=>{
 const f=fixture();await f.warm();await search(f,'hys demo',[{...identity,stock:7,precio:19.9}]);
 const calls=f.requests.length;
 for(const term of ['hys dem','hys de','hys dem','hys d']){
  f.element('search').value=term;f.run('scheduleSalesProductSearch()');
  assert.match(f.element('productRows').innerHTML,/S\/ 19.90/);assert.doesNotMatch(f.element('productRows').innerHTML,/Verificando/);
  assert.equal(f.state.products[0].stock,7);assert.equal(f.requests.length,calls);assert.equal(f.timers.size,0);
 }
});
test('ampliar la búsqueda conserva los conocidos y verifica únicamente las filas sin datos',async()=>{
 const second={...identity,id:'ID-B',nombre:'SH HYS OTHER'},f=fixture();await f.warm([identity,second]);
 await search(f,'hys demo',[{...identity,stock:7,precio:19.9}]);
 f.element('search').value='hys';f.run('scheduleSalesProductSearch()');
 assert.match(f.element('productRows').innerHTML,/S\/ 19.90/);
 assert.equal((f.element('productRows').innerHTML.match(/Verificando datos/g)||[]).length,1);
 assert.equal(f.state.products.find(p=>p.id==='ID-A').__searchPreview,undefined);
 const request=[...f.timers.values()].at(-1)();await Promise.resolve();
 f.requests.at(-1).resolve([{...identity,stock:6,precio:20},{...second,stock:3,precio:15}]);await request;
 assert.match(f.element('productRows').innerHTML,/S\/ 20.00/);assert.match(f.element('productRows').innerHTML,/S\/ 15.00/);
 assert.doesNotMatch(f.element('productRows').innerHTML,/Verificando/);
});
test('reutilizar datos no extiende su vigencia; al caducar vuelve a consultar',async()=>{
 const f=fixture();await f.warm();await search(f,'hys demo',[{...identity,precio:19.9,stock:7}]);
 f.advance(14000);f.element('search').value='hys dem';f.run('scheduleSalesProductSearch()');
 assert.match(f.element('productRows').innerHTML,/S\/ 19.90/);
 f.advance(1000);f.element('search').value='hys de';f.run('scheduleSalesProductSearch()');
 assert.match(f.element('productRows').innerHTML,/Verificando/);assert.equal(f.timers.size,1);
 const pending=[...f.timers.values()].at(-1)();await Promise.resolve();
 f.requests.at(-1).resolve([{...identity,precio:21,stock:5}]);await pending;
 assert.match(f.element('productRows').innerHTML,/S\/ 21.00/);assert.equal(f.state.products[0].stock,5);
});
test('no reutiliza datos de otra sucursal, otra sesión ni después de invalidar por cambios',async()=>{
 for(const kind of ['branch','token','mutation']){
  const f=fixture();await f.warm();await search(f,'hys demo',[{...identity,precio:19.9,stock:7}]);
  if(kind==='branch')f.state.branchId='OTHER';if(kind==='token')f.state.token='OTHER';if(kind==='mutation')f.run('invalidateSalesSearchCache()');
  f.element('search').value='hys dem';f.run('scheduleSalesProductSearch()');
  assert.doesNotMatch(f.element('productRows').innerHTML,/S\/ 19.90/);
 }
});
test('seleccionar una fila reutilizada verifica datos actuales antes de agregar',async()=>{
 const f=fixture();await f.warm();await search(f,'hys demo',[{...identity,precio:19.9,stock:7}]);
 f.element('search').value='hys dem';f.run('scheduleSalesProductSearch()');assert.equal(f.state.products[0].__searchCached,true);
 const pending=f.run('selectQuickSaleProduct("ID-A")');assert.equal(f.added.length,0);
 f.requests.at(-1).resolve([{...identity,precio:22,stock:4}]);await pending;
 assert.equal(f.added[0].precio,22);assert.equal(f.added[0].stock,4);
});
test('una respuesta atrasada no reemplaza una lista reutilizada al volver a una búsqueda más corta',async()=>{
 const f=fixture(),second={...identity,id:'ID-B',nombre:'SH HYS OTHER'};await f.warm([identity,second]);
 await search(f,'hys demo',[{...identity,precio:19.9,stock:7}]);
 f.element('search').value='hys';f.run('scheduleSalesProductSearch()');const pending=[...f.timers.values()].at(-1)();await Promise.resolve();const old=f.requests.at(-1);
 f.element('search').value='hys dem';f.run('scheduleSalesProductSearch()');const calls=f.requests.length;
 old.resolve([{...identity,precio:99,stock:1},second]);await pending;
 assert.equal(f.requests.length,calls);assert.equal(f.state.products.length,1);assert.match(f.element('productRows').innerHTML,/S\/ 19.90/);assert.doesNotMatch(f.element('productRows').innerHTML,/S\/ 99.00/);
});
test('una denegación al seleccionar retira los datos reutilizados y no agrega al carrito',async()=>{
 const f=fixture();await f.warm();await search(f,'hys demo',[{...identity,precio:19.9,stock:7}]);
 f.element('search').value='hys dem';f.run('scheduleSalesProductSearch()');
 const pending=f.run('selectQuickSaleProduct("ID-A")');f.requests.at(-1).reject(Object.assign(Error('Sin permiso'),{status:403}));await pending;
 assert.equal(f.added.length,0);assert.equal(f.state.products.length,0);assert.equal(f.run('cachedSalesProductDetail("ID-A",state.branchId)'),null);
 assert.match(f.element('saleStatus').textContent,/Sin permiso/);
});
test('si una consulta ampliada falla conserva los datos conocidos y retira solo las filas pendientes',async()=>{
 const f=fixture(),second={...identity,id:'ID-B',nombre:'SH HYS OTHER'};await f.warm([identity,second]);
 await search(f,'hys demo',[{...identity,precio:19.9,stock:7}]);f.element('search').value='hys';f.run('scheduleSalesProductSearch()');
 const pending=[...f.timers.values()].at(-1)();await Promise.resolve();f.requests.at(-1).reject(Error('Sin conexión'));await pending;
 assert.equal(f.state.products.length,1);assert.equal(f.state.products[0].id,'ID-A');assert.match(f.element('productRows').innerHTML,/S\/ 19.90/);
 assert.doesNotMatch(f.element('productRows').innerHTML,/Verificando/);assert.match(f.element('saleStatus').textContent,/Sin conexión/);
});
test('más de 30 coincidencias conserva los datos recientes y mantiene la paginación del servidor',async()=>{
 const rows=Array.from({length:35},(_,i)=>({...identity,id:'ID-'+i,nombre:'SH HYS DEMO '+String(i).padStart(2,'0'),precio:10+i,stock:5}));
 const f=fixture();await f.warm(rows);await search(f,'hys demo',rows.slice(0,30));
 f.element('search').value='hys dem';f.run('scheduleSalesProductSearch()');assert.doesNotMatch(f.element('productRows').innerHTML,/Verificando/);
 const first=[...f.timers.values()].at(-1)();await Promise.resolve();assert.match(f.requests.at(-1).url,/offset=0/);
 f.requests.at(-1).resolve(rows.slice(0,30));await first;
 const more=f.run('loadMoreSalesProducts()');assert.match(f.requests.at(-1).url,/offset=30/);f.requests.at(-1).resolve(rows.slice(30));await more;
 assert.equal(f.state.products.length,35);assert.equal(new Set(f.state.products.map(p=>p.id)).size,35);
});
test('escribir muestra nombres antes del debounce y de la respuesta del servidor, sin inventar stock o precios',async()=>{
 const f=fixture();await f.warm();f.element('search').value='hys';f.run('scheduleSalesProductSearch()');
 assert.match(f.element('productRows').innerHTML,/SH HYS DEMO/);assert.match(f.element('productRows').innerHTML,/Verificando datos/);
 assert(!f.element('productRows').innerHTML.includes('S/ 0.00'));assert.equal(f.state.productCache.size,0);
 const timer=[...f.timers.values()].at(-1),network=timer();await Promise.resolve();
 const request=f.requests.find(r=>r.url.includes('&q=hys'));
 request.resolve([{...identity,stock:7,precio:19.9}]);await network;
 assert.match(f.element('productRows').innerHTML,/S\/ 19.90/);assert.doesNotMatch(f.element('productRows').innerHTML,/Verificando/);
});
test('seleccionar una coincidencia consulta datos vigentes antes de agregar; doble clic no duplica',async()=>{
 const f=fixture();await f.warm();f.element('search').value='hys';f.run('scheduleSalesProductSearch()');
 const select=f.run('selectQuickSaleProduct("ID-A")');assert.equal(f.added.length,0);
 await f.run('selectQuickSaleProduct("ID-A")');
 const requests=f.requests.filter(r=>r.url.includes('product_id='));assert.equal(requests.length,1);
 requests[0].resolve([{...identity,stock:3,precio:22.5}]);await select;
 assert.equal(f.added.length,1);assert.equal(f.added[0].precio,22.5);assert.equal(f.added[0].stock,3);assert(!f.added[0].__searchPreview);
});
test('una selección atrasada o un producto desactivado nunca agrega una fila preliminar',async()=>{
 for(const scenario of ['branch','token','term','inactive']){
  const f=fixture();await f.warm();f.element('search').value='hys';f.run('scheduleSalesProductSearch()');
  const select=f.run('selectQuickSaleProduct("ID-A")'),request=f.requests.find(r=>r.url.includes('product_id='));
  if(scenario==='branch')f.state.branchId='OTHER';if(scenario==='token')f.state.token='OTHER';if(scenario==='term')f.element('search').value='isana';
  request.resolve(scenario==='inactive'?[]:[{...identity,precio:10}]);await select;assert.equal(f.added.length,0);
 }
});
test('Productos presenta coincidencias sin botones de edición hasta tener los datos completos',async()=>{
 const f=fixture(),ready=f.run('quickProductSearch.ensure("admin")');await Promise.resolve();f.requests.at(-1).resolve({rows:[{...identity,nombre:'<img> DEMO'}],next_cursor:null});await ready;
 f.element('paSearch').value='demo';assert.equal(f.run('previewQuickAdminProducts()'),true);
 assert.match(f.element('paRows').innerHTML,/&lt;img>/);assert.match(f.element('paRows').innerHTML,/Actualizando datos/);
 assert.doesNotMatch(f.element('paRows').innerHTML,/data-edit-product|data-delete-product|S\/ 0/);
});
test('sin índice disponible se mantiene la búsqueda remota y un fallo retira los resultados preliminares',async()=>{
 const f=fixture();f.element('search').value='hys';f.run('scheduleSalesProductSearch()');
 assert.doesNotMatch(f.element('productRows').innerHTML,/SH HYS DEMO/);
 const first=[...f.timers.values()].at(-1)();await Promise.resolve();
 f.requests.find(r=>r.url.includes('&q=hys')).resolve([{...identity,precio:15}]);await first;
 assert.match(f.element('productRows').innerHTML,/S\/ 15.00/);
 const g=fixture();await g.warm();g.element('search').value='hys';g.run('scheduleSalesProductSearch()');
 const failure=[...g.timers.values()].at(-1)();await Promise.resolve();g.requests.find(r=>r.url.includes('&q=hys')).reject(Error('Sin conexión'));await failure;
 assert.equal(g.state.products.length,0);assert.match(g.element('saleStatus').textContent,/Sin conexión/);
});
