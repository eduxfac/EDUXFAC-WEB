const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const dateText=value=>value instanceof Date?value.toISOString().slice(0,10):String(value||'').slice(0,10);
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
export function expenseInput(b){
 if(typeof b.mes!=='string'||!/^\d{4}-(0[1-9]|1[0-2])$/.test(b.mes))fail(400,'Seleccione el mes del gasto.');
 const mes=validDate(b.mes+'-01','Mes');
 const concepto=typeof b.concepto==='string'?b.concepto.trim():'';
 if(!concepto||concepto.length>120)fail(400,'El concepto debe tener entre 1 y 120 caracteres.');
 if(!['string','number'].includes(typeof b.monto)||!/^\d+(?:\.\d{1,2})?$/.test(String(b.monto))||Number(b.monto)<=0||Number(b.monto)>999999999.99)fail(400,'Ingrese un monto mayor que cero con hasta dos decimales.');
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
 app.post(path,auth,wrap(async(req,res)=>{
  const b=req.body||{},v=expenseInput(b);if(!uuid.test(String(b.id)))fail(400,'Identificador de gasto inválido.');
  const result=await tx(async db=>{
   await access(db,req.user,b.sucursal_id);
   const saved=await db.query(`insert into gastos_mensuales(id,empresa_id,sucursal_id,mes,concepto,monto,pagado,fecha_pago,observaciones,creado_por,actualizado_por)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10) on conflict(id) do nothing returning *`,[b.id,req.user.empresa_id,b.sucursal_id,v.mes,v.concepto,v.monto,v.pagado,v.fecha_pago,v.observaciones,req.user.sub]);
   if(!saved.rows.length){
    const existing=(await db.query(`select * from gastos_mensuales where id=$1 and empresa_id=$2 and sucursal_id=$3 and anulado_at is null`,[b.id,req.user.empresa_id,b.sucursal_id])).rows[0];
    if(!existing||dateText(existing.mes)!==v.mes||existing.concepto!==v.concepto||Number(existing.monto)!==Number(v.monto)||existing.pagado!==v.pagado||dateText(existing.fecha_pago)!==dateText(v.fecha_pago)||existing.observaciones!==v.observaciones)fail(409,'El gasto ya existe con otros datos. Vuelva a cargar el reporte.');
    return existing;
   }
   await audit(db,req.user,'CREAR_GASTO','gastos_mensuales',b.id,{...v,sucursal_id:b.sucursal_id});return saved.rows[0];
  });res.status(201).json(result);
 }));
 for(const [method,suffix] of [['put',''],['patch','/payment'],['delete','']])app[method](path+'/:id'+suffix,auth,wrap(async(req,res)=>{
  const b=req.body||{};if(!uuid.test(req.params.id)||!Number.isInteger(b.version)||b.version<1)fail(400,'Gasto o versión inválida.');
  const result=await tx(async db=>{
   await access(db,req.user,b.sucursal_id);
   const old=(await db.query('select * from gastos_mensuales where id=$1 and empresa_id=$2 and sucursal_id=$3 and anulado_at is null for update',[req.params.id,req.user.empresa_id,b.sucursal_id])).rows[0];
   if(!old)fail(404,'Gasto no encontrado.');if(old.version!==b.version)fail(409,'El gasto cambió. Actualice el reporte antes de guardar.');
   const date=d=>d instanceof Date?d.toISOString().slice(0,10):String(d).slice(0,10);
   const v=method==='delete'?null:expenseInput(method==='patch'?{...old,mes:date(old.mes).slice(0,7),pagado:b.pagado,fecha_pago:b.fecha_pago}:b);
   const updated=method==='delete'?await db.query('update gastos_mensuales set anulado_at=now(),version=version+1,updated_at=now(),actualizado_por=$2 where id=$1 returning *',[old.id,req.user.sub])
    :await db.query('update gastos_mensuales set mes=$2,concepto=$3,monto=$4,pagado=$5,fecha_pago=$6,observaciones=$7,version=version+1,updated_at=now(),actualizado_por=$8 where id=$1 returning *',[old.id,v.mes,v.concepto,v.monto,v.pagado,v.fecha_pago,v.observaciones,req.user.sub]);
   await audit(db,req.user,method==='delete'?'ANULAR_GASTO':method==='patch'?'PAGO_GASTO':'EDITAR_GASTO','gastos_mensuales',old.id,{anterior:old,nuevo:updated.rows[0]});return updated.rows[0];
  });res.json(result);
 }));
}
