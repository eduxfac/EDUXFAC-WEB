import {accessError,UUID_PATTERN} from './company-access.js';

export async function canConsolidateReports(db,user){
 const {rows}=await db.query(`select exists(select 1 from usuario_sucursal us join sucursales s on s.id=us.sucursal_id join roles r on r.id=us.rol_id
 where us.usuario_id=$1 and s.empresa_id=$2 and s.activo and r.nombre='Administrador') and not exists(
 select 1 from sucursales s where s.empresa_id=$2 and s.activo and not exists(
 select 1 from usuario_sucursal us join roles r on r.id=us.rol_id where us.usuario_id=$1 and us.sucursal_id=s.id and r.nombre='Administrador')) allowed`,[user.sub,user.empresa_id]);
 return rows[0]?.allowed===true;
}

// The same scope is used by on-screen reports and downloads; never trust a list from the client.
export async function resolveReportScope(db,user,input,{branchAccess,canGlobal=canConsolidateReports}={}){
 const branch=input.sucursal_id;
 const supplied=Object.hasOwn(input,'sucursales');
 if(branch!==undefined&&(typeof branch!=='string'||branch&&!UUID_PATTERN.test(branch)))throw accessError(400,'REPORT_SCOPE_INVALID','Sucursal inválida.');
 if(supplied&&branch)throw accessError(400,'REPORT_SCOPE_INVALID','Selecciona una sucursal o varias, no ambos filtros.');
 if(branch){await branchAccess(db,user,branch);return {ids:[branch],consolidated:false};}
 if(!(await canGlobal(db,user)))throw accessError(403,'REPORT_SCOPE_DENIED','Solo el administrador autorizado de toda la empresa puede consultar reportes consolidados.');
 let selected=null;
 if(supplied){
  if(typeof input.sucursales!=='string'||input.sucursales.length>40000)throw accessError(400,'REPORT_SCOPE_INVALID','Selección de sucursales inválida.');
  selected=[...new Set(input.sucursales.split(',').map(v=>v.trim()))];
  if(!selected.length||selected.some(v=>!UUID_PATTERN.test(v)))throw accessError(400,'REPORT_SCOPE_INVALID','Selecciona al menos una sucursal válida.');
 }
 const {rows}=await db.query(`select s.id,s.nombre from sucursales s join usuario_sucursal us on us.sucursal_id=s.id join roles r on r.id=us.rol_id
 where s.empresa_id=$1 and us.usuario_id=$2 and r.nombre='Administrador' and ($3::uuid[] is null or s.id=any($3::uuid[])) order by s.nombre`,[user.empresa_id,user.sub,selected]);
 if(!rows.length||selected&&rows.length!==selected.length)throw accessError(403,'REPORT_SCOPE_DENIED','La selección incluye sucursales no autorizadas.');
 return {ids:rows.map(r=>r.id),branches:rows,consolidated:true};
}
