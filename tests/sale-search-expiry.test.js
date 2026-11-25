import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {createFixture,ids} from './helpers/initial-inventory-template-fixture.js';

const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
test('Vencimiento: fecha local legible y ausencia de registro',()=>{
 const context=vm.createContext({});
 vm.runInContext(html.slice(html.indexOf('function saleProductExpiryHtml('),html.indexOf('function renderProducts(){')),context);
 assert.match(context.saleProductExpiryHtml('2029-05-04'),/datetime="2029-05-04">04\/05\/2029<\/time>/);
 for(const value of [null,undefined,'','<img src=x onerror=alert(1)>']){
  assert.match(context.saleProductExpiryHtml(value),/>Sin registro<\/div>/);
 }
});

test('Buscador: vencimiento más próximo con stock, aislado por sucursal y empresa',async t=>{
 const f=await createFixture();t.after(()=>f.close());
 await f.query('delete from lotes where producto_id=$1',[ids.productoA]);
 const search=async()=>{
  const response=await f.request('/api/products?sucursal_id='+ids.sucursalA+'&search_scope=ventas&q=P-A',{token:f.tokenA});
  assert.equal(response.status,200,JSON.stringify(response.data));
  return response.data.find(p=>p.id===ids.productoA);
 };
 assert.equal((await search()).fecha_vencimiento,null);
 const lot=async(branch,number,date,qty)=>f.query('insert into lotes(producto_id,sucursal_id,numero_lote,fecha_vencimiento,cantidad_inicial,cantidad_disponible,costo_unitario) values($1,$2,$3,$4,$5,$5,1)',[ids.productoA,branch,number,date,qty]);
 await lot(ids.sucursalA,'SIN-FECHA',null,5);
 assert.equal((await search()).fecha_vencimiento,null);
 await lot(ids.sucursalA,'FECHA-POSTERIOR','2029-05-04',10);
 await lot(ids.sucursalA,'PRIMERO','2028-02-01',3);
 await lot(ids.sucursalA,'AGOTADO','2020-01-01',0);
 await lot(ids.sucursalA,'NEGATIVO','2019-01-01',-1);
 await lot(ids.sucursalA2,'OTRA-SUCURSAL','2021-01-01',7);
 const p=await search();
 assert.equal(p.fecha_vencimiento,'2028-02-01');
 assert.equal(Number(p.stock),17);
 const denied=await f.request('/api/products?sucursal_id='+ids.sucursalA+'&search_scope=ventas',{token:f.tokenB});
 assert.equal(denied.status,403);
 await f.query("update lotes set cantidad_disponible=0 where producto_id=$1 and numero_lote='PRIMERO'",[ids.productoA]);
 assert.equal((await search()).fecha_vencimiento,'2029-05-04');
});
