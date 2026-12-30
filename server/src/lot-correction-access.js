const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function requireLotCorrection(db,user,branch,capability){
 if(!['lotExpiryEdit','purchaseCostEdit'].includes(capability))throw new Error('Permiso de corrección desconocido.');
 if(typeof branch!=='string'||!uuid.test(branch))throw Object.assign(new Error('Sucursal inválida.'),{status:400});
 const {rows}=await db.query(`select r.nombre rol,
   exists(select 1 from usuario_permisos p where p.usuario_id=us.usuario_id and p.modulo=$4 and p.puede_editar=true) granted
   from usuario_sucursal us
   join usuarios u on u.id=us.usuario_id and u.activo=true
   join sucursales s on s.id=us.sucursal_id and s.empresa_id=u.empresa_id and s.activo=true
   join roles r on r.id=us.rol_id
   where us.usuario_id=$1 and s.id=$2 and s.empresa_id=$3`,[user.sub,branch,user.empresa_id,capability]);
 if(!rows.some(r=>r.rol==='Administrador'||r.granted===true))throw Object.assign(new Error('No tienes permiso para modificar '+(capability==='lotExpiryEdit'?'la fecha de vencimiento':'el costo de compra')+' en esta sucursal.'),{status:403});
}
