import test from 'node:test';import assert from 'node:assert/strict';import {AsyncLocalStorage} from 'node:async_hooks';
import {createFixture,ids} from './helpers/catalog-native-fixture.js';
import {pool,runWithUserContext,runSearchRead,tx} from '../server/src/db.js';
import {createSearchReadScope} from '../server/src/search-read-scope.js';

test('PostgreSQL nativo: petición READ ONLY, limpieza de errores y RLS sin privilegios',{
 skip:process.platform!=='win32'||process.env.EDUXFAC_CATALOG_NATIVE!=='yes'
},async t=>{
 const f=await createFixture();t.after(()=>f.close());
 const user={sub:ids.usuarioA,empresa_id:ids.empresaA,auth_version:'1',readOnlyBranchAccess:true};
 await runWithUserContext(user,async()=>{
  const {value,stats}=await runSearchRead(async()=>{
   assert.equal((await pool.query("select current_setting('transaction_read_only') r")).rows[0].r,'on');
   await assert.rejects(tx(async()=>{}),/transacción de escritura/);
   await assert.rejects(pool.connect(),/otra conexión/);
   return (await pool.query('select count(*)::int n from productos where empresa_id=$1',[ids.empresaA])).rows[0].n;
  });assert.equal(value,1);assert(stats.queries<10);
  await assert.rejects(runSearchRead(()=>pool.query('update productos set nombre=$2 where id=$1',[ids.productoA,'NO DEBE CAMBIAR'])),error=>error.code==='25006');
  await assert.rejects(runSearchRead(()=>pool.query('select 1/0')),error=>error.code==='22012');
  assert.equal((await runSearchRead(()=>pool.query('select nombre from productos where id=$1',[ids.productoA]))).value.rows[0].nombre,'Producto exclusivo A');
 });
 const result=await f.request('/api/products?sucursal_id='+ids.sucursalA+'&q=Producto&search_scope=ventas',{token:f.tokenA});assert.equal(result.status,200,JSON.stringify(result.data));assert.equal(result.data.length,1);
 const role='search_scope_reader';await f.query('CREATE ROLE '+role+' NOLOGIN NOSUPERUSER NOBYPASSRLS');
 await f.query('GRANT USAGE ON SCHEMA public TO '+role+'; GRANT SELECT ON ALL TABLES IN SCHEMA public TO '+role);
 await f.query("ALTER TABLE productos ENABLE ROW LEVEL SECURITY; ALTER TABLE productos FORCE ROW LEVEL SECURITY; CREATE POLICY scope_company ON productos TO "+role+" USING (empresa_id=current_setting('app.search_company')::uuid); ALTER TABLE lotes ENABLE ROW LEVEL SECURITY; ALTER TABLE lotes FORCE ROW LEVEL SECURITY; CREATE POLICY scope_branch ON lotes TO "+role+" USING (sucursal_id=current_setting('app.search_branch')::uuid)");
 const context=new AsyncLocalStorage();
 const scope=createSearchReadScope({currentUser:()=>context.getStore(),connect:()=>f.db.connect(),prepare:async client=>{const user=context.getStore();await client.query('SET LOCAL ROLE '+role);await client.query("select set_config('app.search_company',$1,true),set_config('app.search_branch',$2,true)",[user.empresa_id,user.branch]);},validate:async client=>{const r=(await client.query("select current_setting('transaction_read_only') r,(select rolsuper or rolbypassrls from pg_roles where rolname=current_user) privileged")).rows[0];assert.equal(r.r,'on');assert.equal(r.privileged,false);}});
 for(const actor of [{sub:ids.usuarioA,empresa_id:ids.empresaA,branch:ids.sucursalA},{sub:ids.usuarioB,empresa_id:ids.empresaB,branch:ids.sucursalB}]){
  await context.run(actor,()=>scope.run(async()=>{
   const rows=(await scope.current().query('select empresa_id from productos')).rows;assert(rows.length>0);assert(rows.every(x=>x.empresa_id===actor.empresa_id));
   const stock=(await scope.current().query('select sucursal_id from lotes')).rows;assert(stock.length>0);assert(stock.every(x=>x.sucursal_id===actor.branch));
  }));
 }
});
