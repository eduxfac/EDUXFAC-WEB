import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createFixture,ids} from './helpers/initial-inventory-template-fixture.js';
import {fixedExpenseLabels} from '../server/src/management-expenses.js';

test('Fixed expenses recur in order with independent monthly payments and retained history',async t=>{
 const f=await createFixture();t.after(()=>f.close());
 const report=async(month='2026-12',branch=ids.sucursalA)=>{
  const r=await f.request('/api/reports/center/management?'+new URLSearchParams({sucursal_id:branch,desde:month+'-01',hasta:month+'-28'}),{token:f.tokenA});assert.equal(r.status,200,JSON.stringify(r.data));return r.data;
 };
 const body=(r,values={})=>({sucursal_id:r.sucursal_id,mes:r.mes.slice(0,7),posicion:r.posicion,version:r.version,origen_id:r.origen_id,origen_version:r.origen_version,concepto:r.concepto,monto:String(r.monto),pagado:r.pagado,fecha_pago:r.fecha_pago,observaciones:r.observaciones||'',...values});
 const put=(r,values={},token=f.tokenA)=>f.request('/api/management-expenses/fixed',{token,method:'PUT',body:body(r,values)});
 let december,oldPaid;
 await t.test('Twelve fixed concepts exist in Excel order without inserting data on read',async()=>{
  const before=(await f.query('select count(*) n from gastos_mensuales')).rows[0].n;
  december=await report();assert.deepEqual(december.expenses.map(r=>r.concepto),fixedExpenseLabels);assert.deepEqual(december.expenses.map(r=>r.posicion),Array.from({length:12},(_,i)=>i+1));
  assert.equal(december.summary.gastos,0);assert.ok(december.expenses.every(r=>r.id===null&&r.version===0&&!r.pagado));assert.equal((await f.query('select count(*) n from gastos_mensuales')).rows[0].n,before);
 });
 await t.test('Configure once; next month inherits amount and concept, never check or date',async()=>{
  assert.equal((await put(december.expenses[0],{monto:'1300',pagado:true,fecha_pago:'2026-12-21'})).status,200);
  assert.equal((await put(december.expenses[1],{concepto:'PERSONAL YULISA',monto:'1250',pagado:true,fecha_pago:'2026-12-31'})).status,200);
  oldPaid=(await report()).expenses.slice(0,2);
  const january=await report('2027-01');assert.equal(january.summary.gastos,2550);assert.equal(january.summary.gastos_pagados,0);assert.equal(january.summary.gastos_pendientes,2550);
  assert.equal(january.expenses[1].concepto,'PERSONAL YULISA');assert.equal(january.expenses[0].monto,1300);assert.equal(january.expenses[0].fecha_pago,null);assert.equal(january.expenses[0].id,null);assert.equal(january.expenses[0].heredado,true);
  assert.equal((await report('2026-11')).summary.gastos,0,'Never backfill a month before the first configuration');
 });
 await t.test('Pay inherited amount without duplicating the month, retain December payment',async()=>{
  const jan=(await report('2027-01')).expenses[0];const saved=await put(jan,{pagado:true,fecha_pago:'2027-01-05'});assert.equal(saved.status,200,JSON.stringify(saved));
  assert.equal((await put(jan,{pagado:true,fecha_pago:'2027-01-05'})).status,409,'Concurrent/repeated stale submission must not duplicate');
  const current=(await report('2027-01')).expenses[0];assert.equal(current.pagado,true);assert.equal(current.fecha_pago,'2027-01-05');assert.equal(current.version,1);
  assert.deepEqual((await report()).expenses.slice(0,2),oldPaid);
  assert.equal((await f.query('select id from gastos_mensuales where mes=$1 and posicion=1',['2027-01-01'])).rows.length,1);
 });
 await t.test('Edit amount for this and later months; a zero amount stops recurrence while retaining slot',async()=>{
  const row=(await report('2027-01')).expenses[0];assert.equal((await put(row,{monto:'1500'})).status,200);
  assert.equal((await report('2027-02')).expenses[0].monto,1500);assert.equal((await report()).expenses[0].monto,1300);
  const feb=(await report('2027-02')).expenses[0];assert.equal((await put(feb,{monto:'0',pagado:false,fecha_pago:null})).status,200);
  const march=(await report('2027-03')).expenses;assert.equal(march[0].monto,0);assert.equal(march.length,12);assert.equal(march[1].monto,1250);
  assert.equal((await put(march[0],{pagado:true,fecha_pago:'2027-03-01'})).status,400);
 });
 await t.test('Stale inherited source and foreign company/branch cannot change a fixed slot',async()=>{
  const apr=(await report('2027-04')).expenses[1];const mar=(await report('2027-03')).expenses[1];assert.equal((await put(mar,{monto:'1400'})).status,200);
  assert.equal((await put(apr,{monto:'1200'})).status,409);
  const stale=(await report('2027-04')).expenses[1];assert.equal((await put((await report('2027-03')).expenses[1],{monto:'1450'})).status,200);assert.equal((await put(stale,{monto:'1300'})).status,409,'Changed source version must also reject stale inherited values');
  assert.equal((await put(apr,{},f.tokenB)).status,403);
  assert.equal((await report('2027-04',ids.sucursalA2)).summary.gastos,0);
  assert.equal((await put(apr,{posicion:9999,version:0,origen_id:null})).status,400);
 });
 await t.test('Migration maps existing expenses without changing amounts, IDs, paid checks or dates',async()=>{
  const f2=await createFixture();try{
   const before=[];
   for(const [concepto,monto] of [['AGUA',40],['ALQUILER LOCAL',1300],['PERSONAL YULISA',1250],['PERSONAL ANA MARIA',1000],['QUIMICO FARMACEUTICO',500],['LUZ',150],['INTERNET',80],['Extra uno',20],['Extra dos',30],['Extra tres',40],['Extra cuatro',50]]){
    const r=(await f2.query(`insert into gastos_mensuales(empresa_id,sucursal_id,mes,concepto,monto,pagado,fecha_pago,creado_por,actualizado_por,created_at) values($1,$2,'2026-12-01',$3,$4,true,'2026-12-21',$5,$5,'2026-12-01T00:00:00Z'::timestamptz+$6::int*interval '1 second') returning *`,[ids.empresaA,ids.sucursalA,concepto,monto,ids.usuarioA,before.length])).rows[0];before.push(r);
   }
   await f2.query("delete from eduxfac_migraciones where nombre='gastos_fijos_20261221'");const migration=await readFile(new URL('../database/migrations/023_gastos_fijos.sql',import.meta.url),'utf8');await f2.db.exec(migration);
   const after=(await f2.query('select * from gastos_mensuales order by created_at,id')).rows;
   assert.deepEqual(after.map(({posicion,...row})=>row),before.map(({posicion,...row})=>row));
   const lookup=Object.fromEntries(after.map(r=>[r.concepto,r.posicion]));assert.equal(lookup.AGUA,9);assert.equal(lookup['ALQUILER LOCAL'],1);assert.equal(lookup['PERSONAL YULISA'],2);assert.equal(lookup['PERSONAL ANA MARIA'],3);assert.equal(lookup['Extra cuatro'],13);
   await f2.db.exec(migration);assert.deepEqual((await f2.query('select * from gastos_mensuales order by created_at,id')).rows,after);
  }finally{await f2.close();}
 });
});
