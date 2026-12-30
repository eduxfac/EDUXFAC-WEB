import test from 'node:test';
import assert from 'node:assert/strict';
import {createFixture,ids} from './helpers/initial-inventory-template-fixture.js';

test('Expiry history reads existing audited corrections with branch and company isolation',async t=>{
 const f=await createFixture();t.after(()=>f.close());
 const history=(branch=ids.sucursalA,token=f.tokenA)=>f.request('/api/inventory/expiry-history?sucursal_id='+branch,{token});
 const lot=(await f.query('select id from lotes where producto_id=$1',[ids.productoA])).rows[0].id;
 const patch=await f.request('/api/inventory/lots/'+lot+'/expiry',{token:f.tokenA,method:'PATCH',body:{sucursal_id:ids.sucursalA,fecha_anterior:null,fecha_vencimiento:'2028-02-29',motivo:'Fecha faltante del inventario inicial'}});
 assert.equal(patch.status,200);
 const before=(await f.query('select * from auditoria order by id')).rows;
 const r=await history();assert.equal(r.status,200,JSON.stringify(r.data));assert.equal(r.data.length,1);
 assert.equal(r.data[0].lote,'LOTE-A');assert.equal(r.data[0].fecha_anterior,null);assert.equal(r.data[0].fecha_nueva,'2028-02-29');assert.equal(r.data[0].usuario,'Usuario A');assert.equal(r.data[0].codigo,'P-A');assert.equal(r.data[0].producto,'Producto exclusivo A');assert.equal(r.data[0].motivo,'Fecha faltante del inventario inicial');assert.ok(r.data[0].created_at);
 // Another browser/session obtains the same persisted record without localStorage.
 const token=(await f.login('A')).data.token;
 assert.deepEqual((await history(ids.sucursalA,token)).data,r.data);
 assert.deepEqual((await history(ids.sucursalA2)).data,[]);
 assert.deepEqual((await history(ids.sucursalB,f.tokenB)).data,[]);
 assert.equal((await history(ids.sucursalB)).status,403);
 assert.equal((await history(ids.sucursalA,f.tokenB)).status,403);
 assert.equal((await history(ids.sucursalA,null)).status,401);
 assert.equal((await history('invalid')).status,400);
 assert.deepEqual((await f.query('select * from auditoria order by id')).rows,before);
});
