import test from 'node:test';import assert from 'node:assert/strict';
import {createFixture,ids} from './helpers/initial-inventory-template-fixture.js';

test('búsqueda agrupada conserva aislamiento, permisos financieros y revocación en la siguiente petición',async t=>{
 const f=await createFixture();t.after(()=>f.close());const beforeB=await f.snapshotB();
 const request=async(token,branch)=>{const response=await fetch(f.base+'/api/products?sucursal_id='+branch+'&q=P-A&search_scope=ventas&limit=30',{headers:{Authorization:'Bearer '+token}});return {status:response.status,timing:response.headers.get('Server-Timing'),data:await response.json()};};
 const first=await request(f.tokenA,ids.sucursalA);assert.equal(first.status,200,JSON.stringify(first.data));assert.match(first.timing,/search_queries/);assert.equal(first.data[0].id,ids.productoA);
 assert.equal((await request(f.tokenA,ids.sucursalB)).status,403);
 assert.equal((await request(f.tokenB,ids.sucursalB)).data.length,0);
 const sellerRole=(await f.query("select id from roles where nombre='Cajero / Vendedor'")).rows[0].id;
 await f.query('update usuario_sucursal set rol_id=$2 where usuario_id=$1',[ids.usuarioA,sellerRole]);
 const restricted=await request(f.tokenA,ids.sucursalA);assert.equal(restricted.status,200);assert(!Object.hasOwn(restricted.data[0],'costo_compra'));assert(!Object.hasOwn(restricted.data[0],'ganancia_porcentaje'));
 await f.query("insert into usuario_permisos(usuario_id,modulo,puede_ver) values($1,'sales',false)",[ids.usuarioA]);
 assert.equal((await request(f.tokenA,ids.sucursalA)).status,403);
 const perms=await f.request('/api/auth/permissions',{token:f.tokenA});assert.equal(perms.status,200);assert.equal(perms.data.permissions.sales.ver,false);
 await f.query("update empresa_acceso set estado='SUSPENDIDO' where empresa_id=$1",[ids.empresaA]);assert.equal((await request(f.tokenA,ids.sucursalA)).status,403);
 await f.query("update empresa_acceso set estado='ACTIVO',auth_version=auth_version+1 where empresa_id=$1",[ids.empresaA]);assert.equal((await request(f.tokenA,ids.sucursalA)).status,401);
 assert.deepEqual(await f.snapshotB(),beforeB);
});
