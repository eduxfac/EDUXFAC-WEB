import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import ExcelJS from 'exceljs';
import {createFixture,ids} from './helpers/initial-inventory-template-fixture.js';
import {countWorkbook} from '../server/src/inventory-count.js';

test('Manual stock uses expiry and lot costs; Excel retains entry chronology',async t=>{
 const f=await createFixture();t.after(()=>f.close());
 const otherCompany=await f.snapshotB();
 async function seed(lots){
  const product=randomUUID();
  await f.query('insert into productos(id,empresa_id,codigo_interno,nombre) values($1,$2,$3,$3)',[product,ids.empresaA,product]);
  await f.query("insert into producto_sucursal(producto_id,sucursal_id,origen) values($1,$2,'operacion')",[product,ids.sucursalA]);
  for(const [name,expiry,quantity,cost,entered='2025-01-01'] of lots){
   const lot=(await f.query('insert into lotes(producto_id,sucursal_id,numero_lote,fecha_vencimiento,cantidad_inicial,cantidad_disponible,costo_unitario) values($1,$2,$3,$4,$5,$5,$6) returning id',[product,ids.sucursalA,name,expiry,quantity,cost])).rows[0].id;
   await f.query("insert into movimientos_inventario(empresa_id,sucursal_id,producto_id,lote_id,tipo,cantidad,costo_unitario,created_at) values($1,$2,$3,$4,'COMPRA',$5,$6,$7)",[ids.empresaA,ids.sucursalA,product,lot,quantity,cost,entered]);
  }
  return product;
 }
 const balances=async product=>(await f.query('select numero_lote,fecha_vencimiento::text fecha_vencimiento,cantidad_disponible,costo_unitario,cantidad_inicial from lotes where producto_id=$1 and sucursal_id=$2 order by numero_lote nulls last',[product,ids.sucursalA])).rows;
 const value=async product=>(await balances(product)).reduce((sum,l)=>sum+Number(l.cantidad_disponible)*Number(l.costo_unitario),0);
 const adjust=(product,target,branch=ids.sucursalA)=>f.request('/api/inventory/set-stock',{token:f.tokenA,method:'POST',body:{producto_id:product,sucursal_id:branch,stock_objetivo:target,motivo:'Isolated expiry adjustment test'}});
 const lotSet=[['EARLY','2027-01-01',10,2,'2025-06-01'],['LATE','2028-01-01',10,3,'2025-01-01'],['UNDATED',null,4,5,'2025-02-01']];

 await t.test('increase chooses farthest dated real lot, preserves identity and cost, audits value',async()=>{
  const p=await seed(lotSet),before=await balances(p);
  const r=await adjust(p,29);assert.equal(r.status,201,JSON.stringify(r.data));
  assert.equal(r.data.diferencia,5);
  const after=await balances(p);assert.equal(after.length,3);
  assert.deepEqual(after.map(l=>Number(l.cantidad_disponible)),[10,15,4]);
  assert.deepEqual(after.map(l=>[l.numero_lote,l.fecha_vencimiento,l.costo_unitario,l.cantidad_inicial]),before.map(l=>[l.numero_lote,l.fecha_vencimiento,l.costo_unitario,l.cantidad_inicial]));
  assert.equal(await value(p),85);
  const moves=(await f.query("select tipo,cantidad,costo_unitario,referencia_tipo from movimientos_inventario where producto_id=$1 and tipo='AJUSTE'",[p])).rows;
  assert.equal(moves.length,1);assert.equal(Number(moves[0].cantidad),5);assert.equal(Number(moves[0].costo_unitario),3);assert.equal(moves[0].referencia_tipo,'AJUSTE');
  assert.equal((await f.query("select count(*)::int n from auditoria where entidad_id=$1 and accion='AJUSTAR_STOCK_TOTAL'",[p])).rows[0].n,1);
 });

 await t.test('decrease splits by nearest expiry, then undated real, then legacy balances',async()=>{
  const p=await seed([...lotSet,['AJUSTE-MANUAL',null,3,0]]);
  assert.equal((await adjust(p,12)).status,201);
  let rows=await balances(p);
  assert.equal(Number(rows.find(l=>l.numero_lote==='EARLY').cantidad_disponible),0);
  assert.equal(Number(rows.find(l=>l.numero_lote==='LATE').cantidad_disponible),5);
  assert.equal(Number(rows.find(l=>l.numero_lote==='UNDATED').cantidad_disponible),4);
  assert.equal(await value(p),35);
  assert.equal((await adjust(p,2)).status,201);rows=await balances(p);
  assert.ok(rows.filter(l=>l.numero_lote!=='AJUSTE-MANUAL').every(l=>Number(l.cantidad_disponible)===0));
  assert.equal(Number(rows.find(l=>l.numero_lote==='AJUSTE-MANUAL').cantidad_disponible),2);
 });

 await t.test('decimal targets, invalid targets and unchanged targets preserve exact stock',async()=>{
  const p=await seed(lotSet);
  assert.equal((await adjust(p,24.125)).status,201);
  assert.equal(Number((await balances(p)).find(l=>l.numero_lote==='LATE').cantidad_disponible),10.125);
  const before=await balances(p);
  for(const target of [-1,24.1251])assert.equal((await adjust(p,target)).status,400);
  assert.equal((await adjust(p,24.125)).data.diferencia,0);assert.deepEqual(await balances(p),before);
 });

 await t.test('no real lot uses unnumbered balance and never creates AJUSTE-MANUAL',async()=>{
  const p=await seed([['AJUSTE-MANUAL',null,3,0]]);
  assert.equal((await adjust(p,8)).status,201);
  let rows=await balances(p);assert.equal(rows.length,2);
  assert.equal(Number(rows.find(l=>l.numero_lote===null).cantidad_disponible),5);
  assert.equal(await value(p),0);
  assert.equal((await adjust(p,9)).status,201);rows=await balances(p);assert.equal(rows.length,2);
  assert.equal(Number(rows.find(l=>l.numero_lote===null).cantidad_disponible),6);
  const empty=await seed([]);assert.equal((await adjust(empty,2)).status,201);
  assert.equal((await balances(empty))[0].numero_lote,null);
 });

 await t.test('only undated real lots reuse their own cost',async()=>{
  const p=await seed([['REAL',null,2,4]]);
  assert.equal((await adjust(p,5)).status,201);assert.equal(await value(p),20);
  assert.equal((await balances(p)).length,1);
 });

 await t.test('Excel increase/decrease still follows entry dates, ignores expiry order',async()=>{
  const p=await seed(lotSet);
  async function excel(target){
   const wb=new ExcelJS.Workbook();await wb.xlsx.load(await countWorkbook({query:f.query},ids.empresaA,ids.sucursalA));
   const ws=wb.worksheets[0];for(let i=2;i<=ws.rowCount;i++)if(ws.getCell('A'+i).value===p)ws.getCell('E'+i).value=target;
   return f.request('/api/import/stock-only/commit',{token:f.tokenA,method:'POST',body:{sucursal_id:ids.sucursalA,file_base64:Buffer.from(await wb.xlsx.writeBuffer()).toString('base64')}});
  }
  let r=await excel(29);assert.equal(r.status,201,JSON.stringify(r.data));
  assert.equal(Number((await balances(p)).find(l=>l.numero_lote==='EARLY').cantidad_disponible),15);
  r=await excel(24);assert.equal(r.status,201,JSON.stringify(r.data));
  assert.equal(Number((await balances(p)).find(l=>l.numero_lote==='LATE').cantidad_disponible),5);
 });

 await t.test('foreign company and unlinked branches are rejected without changes',async()=>{
  assert.equal((await adjust(ids.productoB,50)).status,400);
  const p=await seed(lotSet);assert.equal((await adjust(p,50,ids.sucursalA2)).status,400);
  assert.deepEqual(await f.snapshotB(),otherCompany);
 });

 await t.test('failure in a later lot rolls back earlier balances and adjustment history',async()=>{
  const p=await seed(lotSet),before=await balances(p);
  await f.query("CREATE FUNCTION manual_adjustment_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.numero_lote='LATE' AND NEW.cantidad_disponible<OLD.cantidad_disponible THEN RAISE EXCEPTION 'ISOLATED_FAILURE'; END IF; RETURN NEW; END $$; CREATE TRIGGER manual_adjustment_failure BEFORE UPDATE ON lotes FOR EACH ROW EXECUTE FUNCTION manual_adjustment_fail()");
  try{
   const r=await adjust(p,9);assert.equal(r.status,400);assert.match(r.data.error,/ISOLATED_FAILURE/);
   assert.deepEqual(await balances(p),before);
   assert.equal((await f.query('select count(*)::int n from ajustes_inventario where producto_id=$1',[p])).rows[0].n,0);
   assert.equal((await f.query("select count(*)::int n from movimientos_inventario where producto_id=$1 and tipo='AJUSTE'",[p])).rows[0].n,0);
  }finally{await f.query('DROP TRIGGER manual_adjustment_failure ON lotes; DROP FUNCTION manual_adjustment_fail()');}
 });
});
