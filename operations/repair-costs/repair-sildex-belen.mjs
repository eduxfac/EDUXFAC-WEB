import assert from 'node:assert/strict';
const normalize=value=>JSON.parse(JSON.stringify(value));
// One-off repair. No connection or operation on import. Caller supplies a
// restricted tenant connection and the verified pre-repair row backup.
export async function repairSildexBelen(db,backup,{apply=false,reference}={}){
 const s=backup.scope,p=backup.product;
 assert.equal(s.ruc,'20606624043');assert.equal(s.sucursal,'BOTICA BELEN');
 assert.equal(p.nombre.replace(/[^A-Za-z0-9]/g,'').toUpperCase(),'SILDEX100MG');
 assert.match(reference,/^[a-f0-9-]{36}$/i);assert.equal(backup.lots.length,1);
 const original=backup.lots[0];assert.equal(Number(original.costo_unitario),16.78);assert.equal(Number(original.valor_base_costos),0);assert(Number(original.cantidad_disponible)>0);
 await db.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
 try{
  await db.query("SET LOCAL lock_timeout='3s'; SET LOCAL statement_timeout='15s'");
  await db.query("select set_config('app.empresa_id',$1,true),set_config('app.usuario_id',$2,true),set_config('app.sucursal_ids',$3,true)",[s.empresa_id,s.usuario_id,s.sucursal_id]);
  const scope=(await db.query("select p.empresa_id,p.nombre,e.ruc,s.nombre sucursal,s.empresa_id branch_company,u.empresa_id user_company from productos p join empresas e on e.id=p.empresa_id join sucursales s on s.id=$2 join usuarios u on u.id=$3 where p.id=$1 and u.activo=true",[p.id,s.sucursal_id,s.usuario_id])).rows[0];
  assert(scope);assert.equal(scope.empresa_id,s.empresa_id);assert.equal(scope.branch_company,s.empresa_id);assert.equal(scope.user_company,s.empresa_id);assert.equal(scope.ruc,s.ruc);assert.equal(scope.sucursal,'BOTICA BELEN');assert.equal(scope.nombre,p.nombre);
  assert.equal((await db.query('select producto_id from producto_sucursal where producto_id=$1 and sucursal_id=$2 for update',[p.id,s.sucursal_id])).rowCount,1);
  const lots=normalize((await db.query('select * from lotes where producto_id=$1 and sucursal_id=$2 order by id for update',[p.id,s.sucursal_id])).rows);assert.deepEqual(lots,backup.lots,'Stock or lot changed since backup');
  const movements=normalize((await db.query('select * from movimientos_inventario where empresa_id=$1 and producto_id=$2 and sucursal_id=$3 order by created_at,id',[s.empresa_id,p.id,s.sucursal_id])).rows);assert.deepEqual(movements,backup.movements,'Movement history changed since backup');
  const purchases=(await db.query('select cd.id from compra_detalles cd join compras c on c.id=cd.compra_id where cd.producto_id=$1 and c.sucursal_id=$2 and c.empresa_id=$3',[p.id,s.sucursal_id,s.empresa_id])).rows;assert.equal(purchases.length,0,'A purchase is now the source cost; review before repair');
  const prices=async()=>normalize((await db.query('select * from precios_producto where producto_id=$1 and (sucursal_id=$2 or sucursal_id is null) order by id',[p.id,s.sucursal_id])).rows);
  assert.deepEqual(await prices(),backup.prices,'Sale price changed since backup');
  const sales=async()=>normalize((await db.query('select vd.* from venta_detalles vd join ventas v on v.id=vd.venta_id where vd.producto_id=$1 and v.sucursal_id=$2 and v.empresa_id=$3 order by vd.id',[p.id,s.sucursal_id,s.empresa_id])).rows);
  assert.deepEqual(await sales(),backup.saleDetails,'Sale history changed since backup');
  const ledger=(await db.query('select coalesce(sum(cantidad),0) qty,coalesce(sum(cantidad*costo_unitario),0) value,coalesce(sum(cantidad*costo_unitario),0)=$4::numeric*$5::numeric balanced from movimientos_inventario where empresa_id=$1 and producto_id=$2 and sucursal_id=$3',[s.empresa_id,p.id,s.sucursal_id,original.cantidad_disponible,'16.78'])).rows[0];assert.equal(ledger.balanced,true);assert.equal(Number(ledger.qty),Number(original.cantidad_disponible));
  assert.equal((await db.query("select id from auditoria where empresa_id=$1 and entidad_id=$2 and detalle->>'reference'=$3",[s.empresa_id,original.id,reference])).rowCount,0,'Already applied');
  // Revalue the current balance with two NEW opposite movements. Net quantity
  // is zero. The original inventory movement and any sale snapshots stay intact.
  for(const [qty,cost] of [['-'+original.cantidad_disponible,'16.78'],[original.cantidad_disponible,'1.40']])await db.query("insert into movimientos_inventario(empresa_id,sucursal_id,producto_id,lote_id,tipo,cantidad,costo_unitario,referencia_tipo,referencia_id,usuario_id,created_at) values($1,$2,$3,$4,'REVALORIZACION_COSTO',$5,$6,'CORRECCION_COSTO',$7,$8,clock_timestamp())",[s.empresa_id,s.sucursal_id,p.id,original.id,qty,cost,reference,s.usuario_id]);
  const updated=normalize((await db.query('update lotes set costo_unitario=$4 where id=$1 and producto_id=$2 and sucursal_id=$3 returning *',[original.id,p.id,s.sucursal_id,'1.40'])).rows);assert.equal(updated.length,1);
  assert.deepEqual({...updated[0],costo_unitario:original.costo_unitario},original,'Only unit cost may change in the balance');
  const check=(await db.query('select l.costo_unitario=1.40 cost_ok,l.cantidad_disponible=$4::numeric qty_ok,l.valor_base_costos+coalesce((select sum(mi.cantidad*mi.costo_unitario) from movimientos_inventario mi where mi.empresa_id=$1 and mi.producto_id=$2 and mi.sucursal_id=$3 and mi.lote_id=l.id),0)=l.cantidad_disponible*1.40 value_ok,l.cantidad_disponible*1.40 new_value from lotes l where l.id=$5',[s.empresa_id,p.id,s.sucursal_id,original.cantidad_disponible,original.id])).rows[0];assert(check.cost_ok&&check.qty_ok&&check.value_ok,'Valuation check failed');
  const oldIds=movements.map(m=>m.id);assert.deepEqual(normalize((await db.query('select * from movimientos_inventario where id=any($1::uuid[]) order by created_at,id',[oldIds])).rows),movements);
  assert.deepEqual(await sales(),backup.saleDetails);assert.deepEqual(await prices(),backup.prices);
  await db.query("insert into auditoria(empresa_id,usuario_id,accion,entidad,entidad_id,detalle) values($1,$2,'CORREGIR_COSTO_SILDEX_BELEN','lotes',$3,$4::jsonb)",[s.empresa_id,s.usuario_id,original.id,JSON.stringify({reference,producto_id:p.id,sucursal_id:s.sucursal_id,motivo:'Corrección solicitada por el administrador: costo de inventario inicial ingresado por error',costo_anterior:'16.78',costo_corregido:'1.40',stock_conservado:original.cantidad_disponible,valor_nuevo:check.new_value,precio_venta_conservado:true,historial_original_conservado:true})]);
  await db.query(apply?'COMMIT':'ROLLBACK');
  return {applied:apply,reference,product:p.nombre,branch:s.sucursal,oldCost:'16.78',newCost:'1.40',stock:original.cantidad_disponible,salePricesUnchanged:true,historicalRowsUnchanged:true,newValue:check.new_value,newValuationMovements:2};
 }catch(error){await db.query('ROLLBACK');throw error;}
}
