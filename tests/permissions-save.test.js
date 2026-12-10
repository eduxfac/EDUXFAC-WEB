import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {createFixture,ids} from './helpers/initial-inventory-template-fixture.js';

test('guardar permisos repetidos y simultáneos conserva un conjunto completo y revierte errores',async t=>{
 const f=await createFixture();t.after(()=>f.close());
 const role=(await f.query("select id from roles where nombre='Cajero / Vendedor'")).rows[0].id;
 const created=await f.request('/api/admin/users',{token:f.tokenA,method:'POST',body:{nombre:'Vendedor permisos ficticio',usuario:'permissions_fixture',password:'FAKE_PERMISSION_PASSWORD_123',asignaciones:[{sucursal_id:ids.sucursalA,rol_id:role}]}});
 assert.equal(created.status,201,JSON.stringify(created));const user=created.data.id;
 const route='/api/admin/users/'+user+'/permissions';
 const get=()=>f.request(route,{token:f.tokenA});
 const save=(permissions,token=f.tokenA)=>f.request(route,{token,method:'PUT',body:{permissions}});
 const initial=(await get()).data.permissions;
 const first={...initial,financialCost:{ver:true},financialProfit:{ver:false},purchases:{ver:true,crear:true,editar:true,eliminar:false}};
 for(let i=0;i<2;i++)assert.equal((await save(first)).status,200);
 assert.equal((await get()).data.permissions.financialCost.ver,true);
 const alternative={...initial,financialCost:{ver:false},financialProfit:{ver:true},purchases:{ver:false,crear:false,editar:false,eliminar:false}};
 const requests=await Promise.all([save(first),save(alternative),save(first),save(alternative)]);
 assert.ok(requests.every(r=>r.status===200),JSON.stringify(requests));
 const result=(await get()).data.permissions;
 const finalKey=JSON.stringify([result.financialCost.ver,result.financialProfit.ver,result.purchases.crear]);
 assert.ok(['[true,false,true]','[false,true,false]'].includes(finalKey));
 const rows=(await f.query('select * from usuario_permisos where usuario_id=$1 order by modulo',[user])).rows;
 assert.equal(rows.length,Object.keys(initial).length);assert.equal(new Set(rows.map(r=>r.modulo)).size,Object.keys(initial).length);
 const audits=async()=>Number((await f.query("select count(*) n from auditoria where entidad_id=$1 and accion='ACTUALIZAR_PERMISOS'",[user])).rows[0].n);
 const auditBefore=await audits();assert.equal(auditBefore,6);
 await f.query(`CREATE FUNCTION reject_permission_fixture() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.modulo='financialProfit' THEN RAISE EXCEPTION 'FICTITIOUS permission save failure'; END IF; RETURN NEW; END $$;
 CREATE TRIGGER reject_permission_fixture BEFORE INSERT OR UPDATE ON usuario_permisos FOR EACH ROW EXECUTE FUNCTION reject_permission_fixture()`);
 assert.equal((await save(first)).status,400);
 assert.deepEqual((await f.query('select * from usuario_permisos where usuario_id=$1 order by modulo',[user])).rows,rows);
 assert.equal(await audits(),auditBefore);
 await f.query('DROP TRIGGER reject_permission_fixture ON usuario_permisos; DROP FUNCTION reject_permission_fixture()');
 assert.equal((await save({},f.tokenB)).status,404);
 assert.equal((await f.request('/api/admin/users/'+ids.usuarioA+'/permissions',{token:f.tokenA,method:'PUT',body:{permissions:{}}})).status,400);
 assert.deepEqual((await f.query('select * from usuario_permisos where usuario_id=$1 order by modulo',[user])).rows,rows);
});

test('la interfaz envía una solicitud y recupera los controles después de éxito o error',async()=>{
 const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
 const source=html.slice(html.indexOf('  let savingPermissions=false;'),html.indexOf('  window.loadPermissionUsers='));
 for(const fail of [false,true]){
  const nodes={cfgPermUser:{value:'USER',disabled:false},cfgPermStatus:{textContent:''},saveUserPermissions:{disabled:false}};
  const inputs=[{dataset:{permModule:'financialCost',permAction:'ver'},checked:true,disabled:false},{dataset:{permModule:'financialProfit',permAction:'ver'},checked:false,disabled:true}];
  let count=0,finish;
  const ctx=vm.createContext({document:{getElementById:id=>nodes[id],querySelectorAll:()=>inputs},encodeURIComponent,api:(route,options)=>{count++;assert.equal(route,'/api/admin/users/USER/permissions');assert.equal(JSON.parse(options.body).permissions.financialCost.ver,true);return new Promise((resolve,reject)=>finish=()=>fail?reject(Error('Fallo ficticio')):resolve({ok:true}));}});
  vm.runInContext(source,ctx);
  const first=vm.runInContext('savePermissions()',ctx);await vm.runInContext('savePermissions()',ctx);
  assert.equal(count,1);assert.equal(nodes.saveUserPermissions.disabled,true);assert.equal(nodes.cfgPermUser.disabled,true);assert.ok(inputs.every(x=>x.disabled));
  finish();await first;
  assert.equal(nodes.saveUserPermissions.disabled,false);assert.equal(nodes.cfgPermUser.disabled,false);assert.deepEqual(inputs.map(x=>x.disabled),[false,true]);
  assert.match(nodes.cfgPermStatus.textContent,fail?/Fallo ficticio/:/Permisos guardados/);
 }
});
