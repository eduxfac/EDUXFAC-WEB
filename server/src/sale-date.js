import {cashDay,requireWebDailyCash} from './cash-daily.js';

export async function resolveSaleDate(db, role, requested) {
  const today=await cashDay(db);
  const day=requested===undefined?today:requested;
  const parsed=typeof day==='string'?new Date(day+'T00:00:00Z'):new Date(NaN);
  if(typeof day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(day)||day<'0001-01-01'||!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==day)
    throw Object.assign(Error('Fecha de venta inválida.'),{status:400});
  if(day>today)throw Object.assign(Error('La fecha de venta no puede ser futura.'),{status:400});
  if(day<today&&role!=='Administrador')throw Object.assign(Error('Solo el administrador de esta sucursal puede registrar ventas con fecha anterior.'),{status:403});
  return {day,today,backdated:day<today};
}

// Historical receipts belong to their operating day, never to today's session.
// Closed sessions remain immutable; a new session records any later additions.
export async function resolveSaleCash(db,user,branch,id,date,role) {
  if(!date.backdated)return {session:await requireWebDailyCash(db,user,id,branch),created:false};
  if(role!=='Administrador')throw Object.assign(Error('Solo el administrador puede registrar cobros anteriores.'),{status:403});
  await db.query('select pg_advisory_xact_lock(hashtextextended($1,0))',[user.empresa_id+':cash-open:'+branch]);
  let box;
  if(id){
    box=(await db.query(`select c.id from sesiones_caja sc join cajas c on c.id=sc.caja_id join sucursales s on s.id=c.sucursal_id
      where sc.id=$1 and sc.usuario_id=$2 and c.sucursal_id=$3 and s.empresa_id=$4 and c.activo=true`,[id,user.sub,branch,user.empresa_id])).rows[0];
    if(!box)throw Object.assign(Error('La caja indicada no pertenece a este usuario y sucursal.'),{status:403});
  }else{
    box=(await db.query(`select c.id from cajas c join sucursales s on s.id=c.sucursal_id
      where c.sucursal_id=$1 and s.empresa_id=$2 and c.activo=true order by c.nombre,c.id limit 1 for update of c`,[branch,user.empresa_id])).rows[0];
    if(!box)box=(await db.query("insert into cajas(sucursal_id,nombre,activo) values($1,'Caja principal',true) returning id",[branch])).rows[0];
  }
  const existing=(await db.query(`select * from sesiones_caja where caja_id=$1 and usuario_id=$2 and fecha_operativa=$3::date
    and control_diario=true and estado='ABIERTA' order by abierto_en desc,id desc limit 1 for update`,[box.id,user.sub,date.day])).rows[0];
  if(existing)return {session:existing,created:false};
  const session=(await db.query(`insert into sesiones_caja(caja_id,usuario_id,monto_apertura,fecha_operativa,control_diario)
    values($1,$2,0,$3,true) returning *`,[box.id,user.sub,date.day])).rows[0];
  return {session,created:true};
}
