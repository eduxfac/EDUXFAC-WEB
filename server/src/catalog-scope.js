import {accessError,UUID_PATTERN} from './company-access.js';
export async function catalogScope(db,companyId,branchId){
 const company=(await db.query('select catalogo_por_sucursal from empresas where id=$1',[companyId])).rows[0];
 if(!company)throw accessError(403,'EMPRESA_INVALIDA','Empresa no disponible.');
 if(!company.catalogo_por_sucursal)return null;
 if(!UUID_PATTERN.test(String(branchId||'')))throw accessError(400,'SUCURSAL_REQUERIDA','Selecciona una sucursal para trabajar con su catálogo.');
 return branchId;
}
export async function independentTransferProduct(db,user,sourceId,sourceBranch,destinationBranch,destinationId){
 const scope=await catalogScope(db,user.empresa_id,sourceBranch);
 if(!scope)return sourceId;
 if(!UUID_PATTERN.test(String(destinationId||'')))throw new Error('Selecciona el producto equivalente del catálogo de la sucursal destino.');
 const rows=(await db.query(`select p.id,p.catalogo_sucursal_id,p.unidad_medida,p.concentracion,p.presentacion,p.activo
 from productos p join producto_sucursal ps on ps.producto_id=p.id and ps.sucursal_id=p.catalogo_sucursal_id and ps.activo
 where p.empresa_id=$1 and p.id=ANY($2::uuid[]) for share of p`,[user.empresa_id,[sourceId,destinationId]])).rows;
 const source=rows.find(p=>p.id===sourceId&&p.catalogo_sucursal_id===sourceBranch),dest=rows.find(p=>p.id===destinationId&&p.catalogo_sucursal_id===destinationBranch);
 if(!source||!dest||!source.activo||!dest.activo)throw new Error('El producto seleccionado no está activo en el catálogo de origen o destino.');
 const normal=v=>String(v||'').trim().replace(/\s+/g,' ').toLowerCase();
 if(normal(source.unidad_medida)!==normal(dest.unidad_medida))throw new Error('Las unidades de origen y destino son diferentes; no se aplica una conversión automática.');
 for(const field of ['concentracion','presentacion'])if(normal(source[field])&&normal(dest[field])&&normal(source[field])!==normal(dest[field]))throw new Error('La '+field+' de origen y destino es diferente. Verifica el producto equivalente.');
 return destinationId;
}
export async function assertIndependentRequestItems(db,user,branchId,requestId,items){
 if(!await catalogScope(db,user.empresa_id,branchId))return;
 const pending=(await db.query('select producto_id,cantidad-cantidad_atendida pendiente from solicitud_interna_detalles where solicitud_id=$1',[requestId])).rows;
 const supplied=new Map();for(const item of items)supplied.set(item.producto_destino_id,(supplied.get(item.producto_destino_id)||0)+Number(item.cantidad));
 const required=new Map();for(const row of pending)if(Number(row.pendiente)>0)required.set(row.producto_id,(required.get(row.producto_id)||0)+Number(row.pendiente));
 if(required.size!==supplied.size||[...required].some(([id,quantity])=>!Number.isFinite(supplied.get(id))||Math.abs(supplied.get(id)-quantity)>0.0001))throw new Error('La transferencia debe atender exactamente los productos y cantidades pendientes de la sucursal solicitante.');
}
