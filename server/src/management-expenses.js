const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const dateText=value=>value instanceof Date?value.toISOString().slice(0,10):String(value||'').slice(0,10);
// PostgreSQL DATE is a calendar day, not a timestamp. Keep it as text at the
// database boundary: pg otherwise parses midnight in the server's local zone.
const expenseColumns='*,mes::text as mes,fecha_pago::text as fecha_pago';
export const fixedExpenseLabels=Object.freeze(['ALQUILER DEL LOCAL','PERSONAL 1','PERSONAL 2','PERSONAL 3','PERSONAL 4','QUÍMICO FARMACÉUTICO','SERVICIO DE LUZ','SERVICIO DE INTERNET','SERVICIO DE AGUA','OTRO EDITABLE 1','OTRO EDITABLE 2','OTRO EDITABLE 3']);
// Read-only projection. Each month inherits the last configured concept/amount,
// while payment state and dates belong exclusively to that month.
export const managementExpenseCtes=`expense_months as (
 select generate_series(date_trunc('month',$3::date),date_trunc('month',$4::date),interval '1 month')::date mes
), expense_slots as (
 select s.id sucursal_id,s.nombre sucursal,v.posicion,v.concepto from sucursales s
 cross join (values ${fixedExpenseLabels.map((label,i)=>`(${i+1},'${label}')`).join(',')}) v(posicion,concepto)
 where s.empresa_id=$1 and s.id=any($2::uuid[])
 union all
 select distinct s.id,s.nombre,g.posicion,'OTRO EDITABLE '||g.posicion::text
 from gastos_mensuales g join sucursales s on s.id=g.sucursal_id and s.empresa_id=g.empresa_id
 where g.empresa_id=$1 and g.sucursal_id=any($2::uuid[]) and g.posicion>12 and g.anulado_at is null and g.mes<=date_trunc('month',$4::date)::date
), expense_projection as (
 select case when g.mes=m.mes then g.id end id,g.id origen_id,s.sucursal_id,s.sucursal,m.mes::text mes,s.posicion,
 coalesce(g.concepto,s.concepto) concepto,coalesce(g.monto,0)::numeric(14,2) monto,
 (g.mes=m.mes and g.pagado) is true pagado,case when g.mes=m.mes then g.fecha_pago::text end fecha_pago,
 case when g.mes=m.mes then g.observaciones else '' end observaciones,
 case when g.mes=m.mes then g.version else 0 end version,(g.mes<m.mes) is true heredado,coalesce(g.version,0) origen_version
 from expense_slots s cross join expense_months m left join lateral (
  select g.* from gastos_mensuales g where g.empresa_id=$1 and g.sucursal_id=s.sucursal_id and g.posicion=s.posicion
   and g.anulado_at is null and g.mes<=m.mes order by g.mes desc,g.id desc limit 1
 ) g on true
 union all
 select g.id,g.id,g.sucursal_id,s.nombre,g.mes::text,null::integer,g.concepto,g.monto,g.pagado,g.fecha_pago::text,g.observaciones,g.version,false,g.version
 from gastos_mensuales g join sucursales s on s.id=g.sucursal_id and s.empresa_id=g.empresa_id
 where g.empresa_id=$1 and g.sucursal_id=any($2::uuid[]) and g.posicion is null and g.anulado_at is null
  and g.mes between date_trunc('month',$3::date)::date and date_trunc('month',$4::date)::date
)`;
export async function expenseAdministrator(db,user,branches){
 const ids=Array.isArray(branches)?branches:[branches];
 if(!ids.length||ids.some(id=>!uuid.test(String(id))))return false;
 const result=await db.query(`select s.id from sucursales s join usuario_sucursal us on us.sucursal_id=s.id
 join roles r on r.id=us.rol_id join usuarios u on u.id=us.usuario_id and u.activo
 where s.empresa_id=$1 and s.id=any($2::uuid[]) and s.activo and us.usuario_id=$3 and r.nombre='Administrador'`,[user.empresa_id,ids,user.sub]);
 return new Set(result.rows.map(r=>r.id)).size===new Set(ids).size;
}
function validDate(value,label){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||value<'2000-01-01'||value>'2100-12-31'||!Number.isFinite(Date.parse(value))||new Date(value).toISOString().slice(0,10)!==value)fail(400,label+' inválida.');
 return value;
}
export function expenseInput(b,{allowZero=false}={}){
 if(typeof b.mes!=='string'||!/^\d{4}-(0[1-9]|1[0-2])$/.test(b.mes))fail(400,'Seleccione el mes del gasto.');
 const mes=validDate(b.mes+'-01','Mes');
 const concepto=typeof b.concepto==='string'?b.concepto.trim():'';
 if(!concepto||concepto.length>120)fail(400,'El concepto debe tener entre 1 y 120 caracteres.');
 if(!['string','number'].includes(typeof b.monto)||!/^\d+(?:\.\d{1,2})?$/.test(String(b.monto))||Number(b.monto)<0||(!allowZero&&Number(b.monto)===0)||Number(b.monto)>999999999.99)fail(400,'Ingrese un monto válido con hasta dos decimales.');
 if(b.pagado&&Number(b.monto)===0)fail(400,'Ingrese el monto antes de marcar el gasto pagado.');
 if(typeof b.pagado!=='boolean')fail(400,'Estado de pago inválido.');
 const fecha=b.pagado?validDate(b.fecha_pago,'Fecha de pago'):null;
 if(!b.pagado&&b.fecha_pago)fail(400,'Un gasto pendiente no debe tener fecha de pago.');
 const observaciones=b.observaciones??'';
 if(typeof observaciones!=='string'||observaciones.length>500)fail(400,'Las observaciones admiten hasta 500 caracteres.');
 return {mes,concepto,monto:String(b.monto),pagado:b.pagado,fecha_pago:fecha,observaciones:observaciones.trim()};
}
export function registerManagementExpenses(app,{pool,tx,auth,branchAccess,audit}){
 const wrap=fn=>async(req,res)=>{try{await fn(req,res);}catch(e){res.status(e.status||400).json({error:e.message});}};
 async function access(db,user,branch){await branchAccess(db,user,branch);if(!await expenseAdministrator(db,user,branch))fail(403,'Solo el Administrador de esta sucursal puede gestionar sus gastos.');}
 const path='/api/management-expenses';
 app.put(path+'/fixed',auth,wrap(async(req,res)=>{
  const b=req.body||{},v=expenseInput(b,{allowZero:true});
  if(!Number.isInteger(b.posicion)||b.posicion<1||b.posicion>10000||!Number.isInteger(b.version)||b.version<0||!Number.isInteger(b.origen_version)||b.origen_version<0||b.origen_id!=null&&!uuid.test(String(b.origen_id)))fail(400,'Posición o versión de gasto inválida.');
  const result=await tx(async db=>{
   const sourceBranch=b.sucursal_original_id??b.sucursal_id;
   const sourceMonth=b.mes_original==null?v.mes:expenseInput({...b,mes:b.mes_original},{allowZero:true}).mes;
   const moving=sourceBranch!==b.sucursal_id||sourceMonth!==v.mes;
   // Lock both branches in stable order, and require administrator access to both.
   for(const branch of [...new Set([sourceBranch,b.sucursal_id])].sort()){
    await access(db,req.user,branch);
    await db.query('select id from sucursales where id=$1 and empresa_id=$2 for update',[branch,req.user.empresa_id]);
   }
   const old=(await db.query(`select ${expenseColumns} from gastos_mensuales where empresa_id=$1 and sucursal_id=$2 and posicion=$3 and mes<=$4::date and anulado_at is null order by gastos_mensuales.mes desc,id desc limit 1 for update`,[req.user.empresa_id,sourceBranch,b.posicion,sourceMonth])).rows[0];
   if(b.posicion>12&&!old)fail(400,'Seleccione uno de los conceptos fijos disponibles.');
   const sameMonth=old&&dateText(old.mes)===sourceMonth;
   if((sameMonth?old.version:0)!==b.version||(old?.id||null)!==(b.origen_id||null)||(old?.version||0)!==b.origen_version)fail(409,'El gasto fijo cambió. Actualice el reporte antes de guardar.');
   if(moving){
    const occupied=(await db.query('select id from gastos_mensuales where empresa_id=$1 and sucursal_id=$2 and mes=$3::date and posicion=$4 and anulado_at is null',[req.user.empresa_id,b.sucursal_id,v.mes,b.posicion])).rows[0];
    if(occupied)fail(409,'Ya existe un gasto fijo en ese mes y sucursal. Edite su fila para no reemplazarlo.');
    if(sameMonth)await db.query('update gastos_mensuales set anulado_at=now(),version=version+1,updated_at=now(),actualizado_por=$2 where id=$1',[old.id,req.user.sub]);
   }
   const saved=sameMonth&&!moving?await db.query(`update gastos_mensuales set concepto=$2,monto=$3,pagado=$4,fecha_pago=$5,observaciones=$6,version=version+1,updated_at=now(),actualizado_por=$7 where id=$1 returning ${expenseColumns}`,[old.id,v.concepto,v.monto,v.pagado,v.fecha_pago,v.observaciones,req.user.sub])
    :await db.query(`insert into gastos_mensuales(empresa_id,sucursal_id,mes,posicion,concepto,monto,pagado,fecha_pago,observaciones,creado_por,actualizado_por) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10) returning ${expenseColumns}`,[req.user.empresa_id,b.sucursal_id,v.mes,b.posicion,v.concepto,v.monto,v.pagado,v.fecha_pago,v.observaciones,req.user.sub]);
   await audit(db,req.user,moving?'REUBICAR_GASTO_FIJO':'GUARDAR_GASTO_FIJO','gastos_mensuales',saved.rows[0].id,{anterior:old||null,nuevo:saved.rows[0],mes_nuevo:!sameMonth,movido:moving,origen:{sucursal_id:sourceBranch,mes:sourceMonth}});return saved.rows[0];
  });res.json(result);
 }));
 app.post(path,auth,wrap(async(req,res)=>{
  const b=req.body||{},v=expenseInput(b);if(!uuid.test(String(b.id)))fail(400,'Identificador de gasto inválido.');
  const result=await tx(async db=>{
   await access(db,req.user,b.sucursal_id);
   const saved=await db.query(`insert into gastos_mensuales(id,empresa_id,sucursal_id,mes,concepto,monto,pagado,fecha_pago,observaciones,creado_por,actualizado_por)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10) on conflict(id) do nothing returning ${expenseColumns}`,[b.id,req.user.empresa_id,b.sucursal_id,v.mes,v.concepto,v.monto,v.pagado,v.fecha_pago,v.observaciones,req.user.sub]);
   if(!saved.rows.length){
    const existing=(await db.query(`select ${expenseColumns} from gastos_mensuales where id=$1 and empresa_id=$2 and sucursal_id=$3 and anulado_at is null`,[b.id,req.user.empresa_id,b.sucursal_id])).rows[0];
    if(!existing||dateText(existing.mes)!==v.mes||existing.concepto!==v.concepto||Number(existing.monto)!==Number(v.monto)||existing.pagado!==v.pagado||dateText(existing.fecha_pago)!==dateText(v.fecha_pago)||existing.observaciones!==v.observaciones)fail(409,'El gasto ya existe con otros datos. Vuelva a cargar el reporte.');
    return existing;
   }
   await audit(db,req.user,'CREAR_GASTO','gastos_mensuales',b.id,{...v,sucursal_id:b.sucursal_id});return saved.rows[0];
  });res.status(201).json(result);
 }));
 for(const [method,suffix] of [['put',''],['patch','/payment'],['delete','']])app[method](path+'/:id'+suffix,auth,wrap(async(req,res)=>{
  const b=req.body||{};if(!uuid.test(req.params.id)||!Number.isInteger(b.version)||b.version<1)fail(400,'Gasto o versión inválida.');
  const result=await tx(async db=>{
   const sourceBranch=method==='put'?(b.sucursal_original_id??b.sucursal_id):b.sucursal_id;
   for(const branch of [...new Set([sourceBranch,b.sucursal_id])].sort()){
    await access(db,req.user,branch);
    await db.query('select id from sucursales where id=$1 and empresa_id=$2 for update',[branch,req.user.empresa_id]);
   }
   const old=(await db.query(`select ${expenseColumns} from gastos_mensuales where id=$1 and empresa_id=$2 and sucursal_id=$3 and anulado_at is null for update`,[req.params.id,req.user.empresa_id,sourceBranch])).rows[0];
   if(!old)fail(404,'Gasto no encontrado.');if(old.version!==b.version)fail(409,'El gasto cambió. Actualice el reporte antes de guardar.');
   if(old.posicion!=null&&(method==='delete'||method==='put'))fail(400,'Edite el concepto fijo desde su fila. Para dejar de aplicarlo, guarde el monto en cero.');
   const v=method==='delete'?null:expenseInput(method==='patch'?{...old,mes:dateText(old.mes).slice(0,7),pagado:b.pagado,fecha_pago:b.fecha_pago}:b,{allowZero:old.posicion!=null});
   const moving=method==='put'&&sourceBranch!==b.sucursal_id;
   if(moving)await db.query('update gastos_mensuales set anulado_at=now(),version=version+1,updated_at=now(),actualizado_por=$2 where id=$1',[old.id,req.user.sub]);
   const updated=method==='delete'?await db.query(`update gastos_mensuales set anulado_at=now(),version=version+1,updated_at=now(),actualizado_por=$2 where id=$1 returning ${expenseColumns}`,[old.id,req.user.sub])
    :moving?await db.query(`insert into gastos_mensuales(empresa_id,sucursal_id,mes,concepto,monto,pagado,fecha_pago,observaciones,creado_por,actualizado_por) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$9) returning ${expenseColumns}`,[req.user.empresa_id,b.sucursal_id,v.mes,v.concepto,v.monto,v.pagado,v.fecha_pago,v.observaciones,req.user.sub])
    :await db.query(`update gastos_mensuales set mes=$2,concepto=$3,monto=$4,pagado=$5,fecha_pago=$6,observaciones=$7,version=version+1,updated_at=now(),actualizado_por=$8 where id=$1 returning ${expenseColumns}`,[old.id,v.mes,v.concepto,v.monto,v.pagado,v.fecha_pago,v.observaciones,req.user.sub]);
   await audit(db,req.user,method==='delete'?'ANULAR_GASTO':method==='patch'?'PAGO_GASTO':'EDITAR_GASTO','gastos_mensuales',old.id,{anterior:old,nuevo:updated.rows[0],movido:moving});return updated.rows[0];
  });res.json(result);
 }));
}
