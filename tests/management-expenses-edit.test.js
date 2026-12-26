import test from 'node:test';
import assert from 'node:assert/strict';
import {createFixture,ids} from './helpers/initial-inventory-template-fixture.js';
import {installTestDatabase} from '../server/src/db.js';

test('Expense corrections preserve calendar dates and allow all fields with history and isolation',async t=>{
 const f=await createFixture();t.after(()=>f.close());
 // Emulate node-postgres DATE parsing on the production CET server. PGlite
 // alone does not reproduce its local-midnight-to-UTC date shift.
 async function driverQuery(sql,params){
  const result=await f.query(sql,params);
  if(/\b(?:select|returning)\s+\*/i.test(sql)&&/gastos_mensuales/i.test(sql)&&!sql.includes('mes::text')){
   for(const row of result.rows)for(const field of ['mes','fecha_pago'])if(row[field]){
    const day=row[field] instanceof Date?row[field].toISOString().slice(0,10):String(row[field]).slice(0,10);
    row[field]=new Date(day+'T00:00:00+01:00');
   }
  }
  return result;
 }
 installTestDatabase({isolatedTestDatabase:true,query:driverQuery,connect:async()=>({query:driverQuery,release(){}}),end:()=>{}});
 const report=async(branch=ids.sucursalA,month='2026-12')=>{
  const r=await f.request('/api/reports/center/management?'+new URLSearchParams({sucursal_id:branch,desde:month+'-01',hasta:month+'-28'}),{token:f.tokenA});
  assert.equal(r.status,200,JSON.stringify(r.data));return r.data;
 };
 const body=(row,patch={})=>({sucursal_id:row.sucursal_id,mes:row.mes.slice(0,7),sucursal_original_id:row.sucursal_id,mes_original:row.mes.slice(0,7),posicion:row.posicion,version:row.version,origen_id:row.origen_id,origen_version:row.origen_version,concepto:row.concepto,monto:String(row.monto),pagado:row.pagado,fecha_pago:row.fecha_pago,observaciones:row.observaciones||'',...patch});
 const save=(row,patch={},token=f.tokenA)=>f.request('/api/management-expenses/fixed',{token,method:'PUT',body:body(row,patch)});
 let rent;
 await t.test('Paid December rent can be increased repeatedly on a CET server without a false conflict',async()=>{
  rent=(await report()).expenses[0];let r=await save(rent,{monto:'5000',pagado:true,fecha_pago:'2026-12-30'});assert.equal(r.status,200,JSON.stringify(r));assert.equal(r.data.mes,'2026-12-01');assert.equal(r.data.fecha_pago,'2026-12-30');
  rent=(await report()).expenses[0];r=await save(rent,{monto:'5500',concepto:'ALQUILER CORREGIDO',observaciones:'Monto corregido'});assert.equal(r.status,200,JSON.stringify(r));
  rent=(await report()).expenses[0];assert.equal(rent.monto,5500);assert.equal(rent.pagado,true);assert.equal(rent.fecha_pago,'2026-12-30');assert.equal(rent.observaciones,'Monto corregido');
  assert.equal((await report()).summary.gastos,5500);assert.equal((await save(rent,{monto:'5600',fecha_pago:'2026-12-31'})).status,200);
 });
 await t.test('Move the corrected rent to another month and administrator branch without losing the original record',async()=>{
  rent=(await report()).expenses[0];const original=rent.id;
  const r=await save(rent,{sucursal_id:ids.sucursalA2,mes:'2027-01',monto:'5700',pagado:false,fecha_pago:null});assert.equal(r.status,200,JSON.stringify(r));
  assert.equal((await report()).summary.gastos,0);const target=(await report(ids.sucursalA2,'2027-01')).expenses[0];assert.equal(target.monto,5700);assert.equal(target.pagado,false);assert.notEqual(target.id,original);
  const history=(await f.query('select * from gastos_mensuales where id=$1',[original])).rows[0];assert.ok(history.anulado_at);assert.equal(Number(history.monto),5600);assert.equal(history.sucursal_id,ids.sucursalA);
  assert.equal((await save(rent,{sucursal_id:ids.sucursalA2,mes:'2027-01',monto:'9999'})).status,409);
 });
 await t.test('Occupied destinations, stale versions and foreign branches cannot overwrite another expense',async()=>{
  const row=(await report(ids.sucursalA2,'2027-01')).expenses[0];let empty=(await report()).expenses[0];assert.equal((await save(empty,{monto:'100'})).status,200);empty=(await report()).expenses[0];
  const before=(await f.query('select * from gastos_mensuales order by id')).rows;
  assert.equal((await save(empty,{sucursal_id:ids.sucursalA2,mes:'2027-01'})).status,409);
  assert.equal((await save(row,{sucursal_id:ids.sucursalB})).status,403);
  assert.equal((await save(row,{monto:'9000'},f.tokenB)).status,403);
  assert.deepEqual((await f.query('select * from gastos_mensuales order by id')).rows,before);
  assert.equal((await save(row,{monto:'5800'})).status,200);assert.equal((await save(row,{monto:'5900'})).status,409);
 });
 await t.test('Inherited months can be configured elsewhere without changing an earlier paid month',async()=>{
  const before=(await report(ids.sucursalA2,'2027-01')).expenses[0];const inherited=(await report(ids.sucursalA2,'2027-02')).expenses[0];assert.equal(inherited.id,null);
  assert.equal((await save(inherited,{sucursal_id:ids.sucursalA,mes:'2027-03',monto:'6000'})).status,200);
  assert.deepEqual((await report(ids.sucursalA2,'2027-01')).expenses[0],before);assert.equal((await report(ids.sucursalA,'2027-03')).expenses[0].monto,6000);
 });
 await t.test('Legacy expenses keep their calendar month on payment and can change branch with history',async()=>{
  const base={sucursal_id:ids.sucursalA,mes:'2026-12',concepto:'Extra',monto:'25',pagado:true,fecha_pago:'2026-12-30',observaciones:''};
  const {randomUUID}=await import('node:crypto');const id=randomUUID();let r=await f.request('/api/management-expenses',{token:f.tokenA,method:'POST',body:{id,...base}});assert.equal(r.status,201);
  r=await f.request('/api/management-expenses/'+id+'/payment',{token:f.tokenA,method:'PATCH',body:{sucursal_id:ids.sucursalA,version:1,pagado:true,fecha_pago:'2026-12-31'}});assert.equal(r.status,200,JSON.stringify(r));assert.equal(r.data.mes,'2026-12-01');
  r=await f.request('/api/management-expenses/'+id,{token:f.tokenA,method:'PUT',body:{...base,version:2,sucursal_original_id:ids.sucursalA,sucursal_id:ids.sucursalA2,mes:'2027-02',monto:'35',concepto:'Extra corregido',observaciones:'Corrección'}});assert.equal(r.status,200,JSON.stringify(r));assert.equal(r.data.sucursal_id,ids.sucursalA2);assert.equal(r.data.mes,'2027-02-01');assert.equal(r.data.fecha_pago,'2026-12-30');
  assert.ok((await f.query('select anulado_at from gastos_mensuales where id=$1',[id])).rows[0].anulado_at);
 });
 await t.test('A failed audit rolls back both sides of a move',async()=>{
  const row=(await report(ids.sucursalA,'2027-03')).expenses[0];const before=(await f.query('select * from gastos_mensuales order by id')).rows;
  await f.db.exec("create function reject_move_audit() returns trigger language plpgsql as $$ begin if NEW.accion='REUBICAR_GASTO_FIJO' then raise exception 'synthetic audit failure'; end if; return NEW; end $$; create trigger reject_move_audit before insert on auditoria for each row execute function reject_move_audit();");
  assert.equal((await save(row,{mes:'2027-04'})).status,400);assert.deepEqual((await f.query('select * from gastos_mensuales order by id')).rows,before);
 });
});
