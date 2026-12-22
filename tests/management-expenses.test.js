import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {createFixture,ids} from './helpers/initial-inventory-template-fixture.js';

test('Monthly expenses: management result, payments, isolation, versions and audit',async t=>{
 const f=await createFixture();t.after(()=>f.close());
 const path='/api/management-expenses';
 const request=(suffix='',method='POST',body={},token=f.tokenA)=>f.request(path+suffix,{token,method,body});
 const base={sucursal_id:ids.sucursalA,mes:'2026-12',concepto:'Alquiler del local',monto:'2000.00',pagado:false,fecha_pago:null,observaciones:''};
 const add=(b={})=>request('','POST',{id:randomUUID(),...base,...b});
 const report=async(branch=ids.sucursalA,from='2026-12-01',to='2026-12-21')=>{
  const r=await f.request('/api/reports/center/management?'+new URLSearchParams({sucursal_id:branch,desde:from,hasta:to}),{token:f.tokenA});assert.equal(r.status,200,JSON.stringify(r.data));return r.data;
 };
 const sale=(await f.query("insert into ventas(empresa_id,sucursal_id,subtotal,total,usuario_id,created_at) values($1,$2,18877.29,18877.29,$3,'2026-12-15 12:00:00-05') returning id",[ids.empresaA,ids.sucursalA,ids.usuarioA])).rows[0].id;
 await f.query('insert into venta_detalles(venta_id,producto_id,cantidad,precio_unitario,costo_snapshot,total) values($1,$2,1,18877.29,10157.02,18877.29)',[sale,ids.productoA]);
 let rent;
 await t.test('Creates 8000 in monthly expenses; 8720.27 gross leaves 720.27',async()=>{
  rent=await add();assert.equal(rent.status,201,JSON.stringify(rent));
  for(const [concepto,monto,pagado] of [['Personal 1','1600',true],['Personal 2','1600',true],['Personal 3','1600',false],['Agua','70',true],['Luz','180',true],['Químico farmacéutico','700',true],['Internet','100',true],['Otros','150',true]])assert.equal((await add({concepto,monto,pagado,fecha_pago:pagado?'2026-12-20':null})).status,201);
  const r=await report();assert.equal(r.summary.utilidad,8720.27);assert.equal(r.summary.gastos,8000);assert.equal(r.summary.utilidad_despues_gastos,720.27);assert.equal(r.summary.gastos_pagados,4400);assert.equal(r.summary.gastos_pendientes,3600);assert.equal(r.expenses.filter(e=>Number(e.monto)>0).length,9);
  assert.equal(Number(r.rows[0].gastos),8000);assert.equal(Number(r.rows[0].utilidad_despues_gastos),720.27);
 });
 await t.test('Mark paid, correct payment date and undo; total/result do not change',async()=>{
  const r=await request('/'+rent.data.id+'/payment','PATCH',{sucursal_id:ids.sucursalA,version:1,pagado:true,fecha_pago:'2026-12-05'});assert.equal(r.status,200,JSON.stringify(r));assert.equal(r.data.version,2);
  let summary=(await report()).summary;assert.equal(summary.gastos_pagados,6400);assert.equal(summary.gastos_pendientes,1600);assert.equal(summary.utilidad_despues_gastos,720.27);
  const date=await request('/'+rent.data.id+'/payment','PATCH',{sucursal_id:ids.sucursalA,version:2,pagado:true,fecha_pago:'2026-12-06'});assert.equal(date.status,200);
  assert.equal((await request('/'+rent.data.id+'/payment','PATCH',{sucursal_id:ids.sucursalA,version:2,pagado:false,fecha_pago:null})).status,409);
  assert.equal((await request('/'+rent.data.id+'/payment','PATCH',{sucursal_id:ids.sucursalA,version:3,pagado:false,fecha_pago:null})).status,200);
  summary=(await report()).summary;assert.equal(summary.gastos_pagados,4400);assert.equal(summary.utilidad_despues_gastos,720.27);
  assert.equal(Number((await f.query('select count(*) n from movimientos_caja')).rows[0].n),0,'Expense payments do not alter physical cash');
 });
 await t.test('Retry creation is idempotent and conflicting payload rejected',async()=>{
  const b={id:randomUUID(),...base,mes:'2027-01',pagado:true,fecha_pago:'2027-01-05'};
  assert.equal((await request('','POST',b)).status,201);assert.equal((await request('','POST',b)).status,201);
  assert.equal((await request('','POST',{...b,monto:'999'})).status,409);
  assert.equal(Number((await f.query('select count(*) n from gastos_mensuales where id=$1',[b.id])).rows[0].n),1);
 });
 await t.test('Monthly expense filters, aggregation without sales, company and branch boundaries',async()=>{
  assert.equal((await add({sucursal_id:ids.sucursalA2,monto:'100',concepto:'Sucursal A2'})).status,201);
  assert.equal((await report(ids.sucursalA2)).summary.utilidad_despues_gastos,-100);
  assert.equal((await report(ids.sucursalA,'2026-11-01','2026-11-30')).expenses.filter(e=>Number(e.monto)>0).length,0);
  assert.equal((await report(ids.sucursalA,'2026-12-15','2026-12-16')).summary.gastos,8000,'Partial month includes the full monthly expenses');
  const all=await f.request('/api/reports/center/management?desde=2026-12-01&hasta=2026-12-31',{token:f.tokenA});assert.equal(all.status,200,JSON.stringify(all));assert.equal(all.data.summary.gastos,8100);assert.equal(all.data.summary.utilidad_despues_gastos,620.27);
  const before=await f.snapshotB();
  assert.equal((await request('','POST',{id:randomUUID(),...base},f.tokenB)).status,403);
  assert.equal((await request('/'+rent.data.id,'PUT',{...base,version:4},f.tokenB)).status,403);
  assert.equal((await request('/'+rent.data.id,'DELETE',{sucursal_id:ids.sucursalB,version:4},f.tokenB)).status,404);
  assert.deepEqual(await f.snapshotB(),before);
 });
 await t.test('Amount/date validation prevents invalid payments and totals',async()=>{
  for(const patch of [{monto:0},{monto:-1},{monto:'1.001'},{monto:'1e2'},{monto:9999999999},{mes:'2026-13'},{concepto:''},{pagado:'true'},{pagado:true,fecha_pago:null},{pagado:true,fecha_pago:'2026-02-30'},{pagado:false,fecha_pago:'2026-12-05'},{observaciones:'x'.repeat(501)}])assert.equal((await add(patch)).status,400,JSON.stringify(patch));
 });
 await t.test('Edit and annul retain history and use optimistic locking',async()=>{
  const updated=await request('/'+rent.data.id,'PUT',{...base,version:4,monto:'3000',concepto:'Alquiler corregido'});assert.equal(updated.status,200,JSON.stringify(updated));
  assert.equal((await report()).summary.utilidad_despues_gastos,-279.73);
  assert.equal((await request('/'+rent.data.id,'DELETE',{sucursal_id:ids.sucursalA,version:4})).status,409);
  assert.equal((await request('/'+rent.data.id,'DELETE',{sucursal_id:ids.sucursalA,version:5})).status,200);
  assert.equal((await report()).summary.gastos,6000);
  assert.ok((await f.query('select anulado_at from gastos_mensuales where id=$1',[rent.data.id])).rows[0].anulado_at);
  assert.equal(Number((await f.query("select count(*) n from auditoria where entidad='gastos_mensuales' and entidad_id=$1",[rent.data.id])).rows[0].n),6);
 });
 await t.test('Audit failure rolls back expense creation',async()=>{
  await f.db.exec("create function reject_expense_audit() returns trigger language plpgsql as $$ begin if NEW.entidad='gastos_mensuales' then raise exception 'audit failure'; end if; return NEW; end $$; create trigger reject_expense_audit before insert on auditoria for each row execute function reject_expense_audit();");
  const id=randomUUID();assert.equal((await add({id})).status,400);assert.equal((await f.query('select id from gastos_mensuales where id=$1',[id])).rows.length,0);await f.db.exec('drop trigger reject_expense_audit on auditoria');
 });
 await t.test('An administrator in another branch does not grant expense access here',async()=>{
  const role=(await f.query("select id from roles where nombre='Almacén'")).rows[0].id;await f.query('update usuario_sucursal set rol_id=$3 where usuario_id=$1 and sucursal_id=$2',[ids.usuarioA,ids.sucursalA,role]);
  assert.equal((await add()).status,403);assert.equal((await report()).expenses,undefined);
 });
 await t.test('Migration can run again without changing expense records',async()=>{
  const before=(await f.query('select * from gastos_mensuales order by id')).rows;await f.db.exec(await readFile(new URL('../database/migrations/022_gastos_mensuales.sql',import.meta.url),'utf8'));assert.deepEqual((await f.query('select * from gastos_mensuales order by id')).rows,before);
 });
});

test('Expense migration preserves global RLS role separation and branch filtering',async t=>{
 const f=await createFixture();t.after(()=>f.close());
 await f.query(`insert into gastos_mensuales(empresa_id,sucursal_id,mes,concepto,monto,creado_por,actualizado_por) values($1,$2,'2026-12-01','Private expense',100,$3,$3)`,[ids.empresaA,ids.sucursalA,ids.usuarioA]);
 await f.db.exec(`create role expense_tenant;create role expense_migrator;create role expense_backup;create role expense_auth;
 alter table ajustes_inventario enable row level security;
 create policy f10_tenant on ajustes_inventario to expense_tenant using(true);
 create policy f10_migrator on ajustes_inventario to expense_migrator using(true);
 create policy f10_backup on ajustes_inventario for select to expense_backup using(true);
 grant usage on schema public to expense_tenant,expense_backup,expense_auth;`);
 await f.db.exec(await readFile(new URL('../database/migrations/022_gastos_mensuales.sql',import.meta.url),'utf8'));
 const flags=(await f.query("select relrowsecurity,relforcerowsecurity from pg_class where oid='gastos_mensuales'::regclass")).rows[0];assert.deepEqual(flags,{relrowsecurity:true,relforcerowsecurity:true});
 await f.db.exec('set role expense_tenant');
 try{
  await f.query("select set_config('app.empresa_id',$1,false),set_config('app.sucursal_ids',$2,false)",[ids.empresaA,ids.sucursalA]);assert.equal((await f.query('select * from gastos_mensuales')).rows.length,1);
  await f.query("select set_config('app.sucursal_ids',$1,false)",[ids.sucursalA2]);assert.equal((await f.query('select * from gastos_mensuales')).rows.length,0);
  await f.query("select set_config('app.empresa_id',$1,false),set_config('app.sucursal_ids',$2,false)",[ids.empresaB,ids.sucursalB]);assert.equal((await f.query('select * from gastos_mensuales')).rows.length,0);
 }finally{await f.db.exec('reset role');}
 assert.equal((await f.query("select has_table_privilege('expense_auth','gastos_mensuales','SELECT') allowed")).rows[0].allowed,false);
 assert.equal((await f.query("select has_table_privilege('expense_backup','gastos_mensuales','UPDATE') allowed")).rows[0].allowed,false);
 assert.equal((await f.query("select has_table_privilege('expense_tenant','gastos_mensuales','DELETE') allowed")).rows[0].allowed,false);
});
