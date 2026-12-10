import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const html=readFileSync(process.env.EDUXFAC_PURCHASE_HTML||new URL('../public/index.html',import.meta.url),'utf8');
function ui(){
 const elements=new Map();
 const c={clearTimeout,state:{branchId:'A'},esc:s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;'),money:n=>'S/ '+Number(n).toFixed(2)};
 c.$=id=>{if(!elements.has(id))elements.set(id,{innerHTML:'',textContent:'',value:'',classList:{add(){}},replaceChildren(){this.innerHTML=''},querySelectorAll:()=>[]});return elements.get(id);};
 vm.createContext(c);
 vm.runInContext(html.slice(html.indexOf('function stockHtml('),html.indexOf('function rememberProducts(')),c);
 vm.runInContext('let purchaseItems=[],purchaseSearchResults=[],purchaseSearchTimer=null;\n'+html.slice(html.indexOf('function purchaseLineTotal('),html.indexOf('async function searchPurchaseProducts(')),c);
 return {c,items:()=>vm.runInContext('purchaseItems',c),rows:()=>c.$('purchaseItemRows').innerHTML};
}
const product={id:'P',nombre:'ABRILAR',stock:'13.500',precio:28.9,costo_compra:25.9};
test('Stock seleccionado permanece visible aunque cambien cantidad y costo; no suma la compra pendiente',()=>{
 const f=ui();f.c.addProductToPurchase(product);
 assert.match(f.rows(),/purchase-current-stock[^>]*>13\.5<\/span>/);
 f.items()[0].cantidad=100;f.items()[0].costo_unitario=2;f.c.renderPurchaseItems();
 assert.match(f.rows(),/purchase-current-stock[^>]*>13\.5<\/span>/);
 assert.equal(f.c.$('purchaseGrandTotal').textContent,'S/ 200.00');
 assert.equal(f.c.$('buySearch').value,'');
});
test('Volver a seleccionar actualiza stock sin duplicar filas ni alterar el costo nuevo',()=>{
 const f=ui();f.c.addProductToPurchase(product);f.items()[0].costo_unitario=9;
 f.c.addProductToPurchase({...product,stock:7});
 assert.equal(f.items().length,1);assert.equal(f.items()[0].cantidad,2);assert.equal(f.items()[0].costo_unitario,9);
 assert.match(f.rows(),/purchase-current-stock[^>]*>7<\/span>/);
});
test('Conserva cero, fracciones y negativos; no inventa cero cuando falta el stock',()=>{
 for(const stock of [0,2.125,-3]){
  const f=ui();f.c.addProductToPurchase({...product,stock});
  assert.equal(f.items()[0].stock_actual,stock);
  assert.match(f.rows(),stock<0?/stock-negative">-3/:new RegExp('purchase-current-stock[^>]*>'+String(stock).replace('.','\\.')));
 }
 for(const stock of [null,undefined,'',NaN,'inválido']){
  const f=ui();f.c.addProductToPurchase({...product,stock});assert.doesNotMatch(f.rows(),/class="purchase-current-stock"/);assert.match(f.rows(),/consultar el stock/);
 }
});
test('Al cambiar de sucursal no muestra el stock del local anterior',()=>{
 const f=ui();f.c.addProductToPurchase(product);f.c.state.branchId='B';f.c.renderPurchaseItems();
 assert.doesNotMatch(f.rows(),/class="purchase-current-stock"/);
 f.c.addProductToPurchase({...product,stock:40});assert.match(f.rows(),/purchase-current-stock[^>]*>40<\/span>/);
});
test('Tabla coloca Stock actual entre Producto y Cantidad y conserva la celda vacía alineada',()=>{
 assert.match(html,/<table class="purchase-table"><thead><tr><th>Producto<\/th><th class="purchase-stock-cell">Stock actual<\/th><th>Cantidad<\/th>/);
 const f=ui();f.c.renderPurchaseItems();assert.match(f.rows(),/colspan="12"/);
 for(const m of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi))if(m[1].trim())new vm.Script(m[1]);
});
