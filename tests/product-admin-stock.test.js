import test from 'node:test';
import assert from 'node:assert/strict';
import {createFixture,ids} from './helpers/initial-inventory-template-fixture.js';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

test('Product results put stock between product and price and display zero and fractions',async()=>{
 const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
 const source=html.slice(html.indexOf('let adminProductSearchRequest='),html.indexOf('async function toggleProductStatus'));
 const elements=Object.fromEntries(['paSearch','paRows','paListWrap','paListHint'].map(id=>[id,{value:'test',classList:{add(){},remove(){}}}]));
 let products=[{id:'test',nombre:'Test',stock:11.125,precio:5,stock_minimo:1}];
 const ctx=vm.createContext({masterProducts:[],state:{branchId:'branch'},$:id=>elements[id],api:async()=>products,esc:s=>s??'',money:n=>'S/ '+n,document:{querySelectorAll:()=>[]}});
 vm.runInContext(source,ctx);await vm.runInContext('loadAdminProducts()',ctx);
 assert.match(html,/<th>Producto<\/th><th>Stock actual<\/th><th>Precio<\/th>/);
 assert.match(elements.paRows.innerHTML,/>11\.125<\/td><td>S\/ 5<\/td>/);
 products=[{id:'zero',nombre:'Zero',stock:'0.000',precio:5}];await vm.runInContext('loadAdminProducts()',ctx);
 assert.match(elements.paRows.innerHTML,/>0<\/td><td>S\/ 5<\/td>/);
 products=[];await vm.runInContext('loadAdminProducts()',ctx);assert.match(elements.paRows.innerHTML,/colspan="8"/);
});

test('Product catalog stock sums lots in the selected branch and keeps tenant access',async()=>{
 const f=await createFixture();
 try{
  await f.query('insert into lotes(producto_id,sucursal_id,numero_lote,cantidad_inicial,cantidad_disponible) values($1,$2,$3,1.125,1.125)',[ids.productoA,ids.sucursalA,'SECOND']);
  await f.query('insert into lotes(producto_id,sucursal_id,numero_lote,cantidad_inicial,cantidad_disponible) values($1,$2,$3,99,99)',[ids.productoA,ids.sucursalA2,'OTHER-BRANCH']);
  const list=branch=>f.request('/api/admin/products?sucursal_id='+branch+'&include_inactive=true&q=Producto',{token:f.tokenA});
  const a=await list(ids.sucursalA);
  assert.equal(a.status,200);assert.equal(a.data.length,1);assert.equal(Number(a.data[0].stock),11.125);
  const b=await list(ids.sucursalA2);assert.equal(b.status,200);assert.equal(Number(b.data[0].stock),99);
  await f.query('delete from lotes where producto_id=$1 and sucursal_id=$2',[ids.productoA,ids.sucursalA2]);
  assert.equal(Number((await list(ids.sucursalA2)).data[0].stock),0);
  assert.equal((await list(ids.sucursalB)).status,403);
 }finally{await f.close();}
});
