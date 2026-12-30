import test from 'node:test';
import assert from 'node:assert/strict';
import {createFixture,ids} from './helpers/initial-inventory-template-fixture.js';
import {validExpiry} from '../server/src/lot-expiry.js';

test('Expiry dates must be exact calendar dates',()=>{
 for(const value of ['2028-02-29','2026-12-31','0001-01-01'])assert.equal(validExpiry(value),true);
 for(const value of ['2026-02-29','2026-04-31','0000-01-01','2026-1-01','2026-12-30T00:00:00Z',null,123])assert.equal(validExpiry(value),false);
});

test('Administrator corrects a lot with audit, isolation, and stale edit protection',async t=>{
 const f=await createFixture();t.after(()=>f.close());
 const lot=(await f.query('select id from lotes where producto_id=$1',[ids.productoA])).rows[0].id;
 const foreign=(await f.query('select id from lotes where producto_id=$1',[ids.productoB])).rows[0].id;
 const snapshotB=await f.snapshotB();
 const list=(product=ids.productoA,branch=ids.sucursalA)=>f.request(`/api/inventory/products/${product}/lots?sucursal_id=${branch}`,{token:f.tokenA});
 const patch=(body={},id=lot,token=f.tokenA)=>f.request(`/api/inventory/lots/${id}/expiry`,{method:'PATCH',token,body:{sucursal_id:ids.sucursalA,fecha_anterior:null,fecha_vencimiento:'2028-02-29',motivo:'Error al cargar inventario inicial',...body}});
 const snapshot=async()=>({lot:(await f.query('select * from lotes where id=$1',[lot])).rows[0],moves:(await f.query('select * from movimientos_inventario where lote_id=$1',[lot])).rows});

 await t.test('all lots including undated, depleted, and far future remain selectable',async()=>{
  await f.query("update lotes set cantidad_disponible=0,fecha_vencimiento='2040-01-01' where id=$1",[lot]);
  let r=await list();assert.equal(r.status,200,JSON.stringify(r.data));assert.equal(r.data[0].fecha_vencimiento,'2040-01-01');
  await f.query('update lotes set cantidad_disponible=10,fecha_vencimiento=null where id=$1',[lot]);
  r=await list();assert.equal(r.data[0].fecha_vencimiento,null);
 });
 await t.test('anonymous and foreign company/branch/lot attempts fail',async()=>{
  assert.equal((await patch({},lot,null)).status,401);
  assert.equal((await list(ids.productoB,ids.sucursalB)).status,403);
  assert.equal((await patch({},foreign)).status,404);
  assert.equal((await patch({sucursal_id:ids.sucursalB})).status,403);
  assert.equal((await patch({sucursal_id:ids.sucursalA2})).status,404);
  assert.equal((await list(ids.productoB)).data.length,0);
 });
 await t.test('invalid inputs do not modify the lot',async()=>{
  const before=await snapshot();
  for(const body of [{fecha_vencimiento:'2027-02-29'},{fecha_vencimiento:null},{motivo:' '},{motivo:'a'.repeat(501)},{fecha_anterior:'bad'},{fecha_anterior:undefined}])assert.equal((await patch(body)).status,400);
  assert.deepEqual(await snapshot(),before);
 });
 await t.test('correction only changes the date and atomically records actor and reason',async()=>{
  const before=await snapshot();const r=await patch();assert.equal(r.status,200,JSON.stringify(r.data));
  const after=await snapshot();assert.equal(after.lot.fecha_vencimiento.toISOString().slice(0,10),'2028-02-29');
  after.lot.fecha_vencimiento=before.lot.fecha_vencimiento;assert.deepEqual(after,before);
  const audit=(await f.query("select usuario_id,detalle from auditoria where accion='CORREGIR_VENCIMIENTO_LOTE' and entidad_id=$1",[lot])).rows;
  assert.equal(audit.length,1);assert.equal(audit[0].usuario_id,ids.usuarioA);
  assert.deepEqual(audit[0].detalle,{sucursal_id:ids.sucursalA,producto_id:ids.productoA,numero_lote:'LOTE-A',fecha_anterior:null,fecha_nueva:'2028-02-29',motivo:'Error al cargar inventario inicial'});
  assert.equal((await list()).data[0].fecha_vencimiento,'2028-02-29');
 });
 await t.test('stale and unchanged edits cannot overwrite the current value',async()=>{
  assert.equal((await patch({fecha_vencimiento:'2030-01-01'})).status,409);
  assert.equal((await patch({fecha_anterior:'2028-02-29'})).status,400);
  assert.equal((await list()).data[0].fecha_vencimiento,'2028-02-29');
 });
 await t.test('audit failure rolls the date back',async()=>{
  await f.query("CREATE FUNCTION expiry_audit_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.accion='CORREGIR_VENCIMIENTO_LOTE' THEN RAISE EXCEPTION 'ISOLATED_AUDIT_FAILURE'; END IF; RETURN NEW; END $$; CREATE TRIGGER expiry_audit_failure BEFORE INSERT ON auditoria FOR EACH ROW EXECUTE FUNCTION expiry_audit_fail()");
  const r=await patch({fecha_anterior:'2028-02-29',fecha_vencimiento:'2029-01-01'});assert.equal(r.status,400);
  assert.equal((await list()).data[0].fecha_vencimiento,'2028-02-29');
  await f.query('DROP TRIGGER expiry_audit_failure ON auditoria; DROP FUNCTION expiry_audit_fail()');
 });
 await t.test('delegated inventory permission and admin role in another branch cannot bypass restriction',async()=>{
  const role=(await f.query("select id from roles where nombre='Almacén'")).rows[0].id;
  await f.query('update usuario_sucursal set rol_id=$2 where usuario_id=$1 and sucursal_id=$3',[ids.usuarioA,role,ids.sucursalA]);
  assert.equal((await patch({fecha_anterior:'2028-02-29',fecha_vencimiento:'2029-01-01'})).status,403);
  assert.equal((await list()).status,403);
  await f.query('update usuario_sucursal set rol_id=$2 where usuario_id=$1',[ids.usuarioA,role]);
  assert.equal((await patch({fecha_anterior:'2028-02-29',fecha_vencimiento:'2029-01-01'})).status,403);
  assert.equal((await list()).status,403);
 });
 assert.deepEqual(await f.snapshotB(),snapshotB);
});
