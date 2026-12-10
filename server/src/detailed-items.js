const fail=message=>Object.assign(Error(message),{status:400});
// Resolve only the current line. A full UNION view would scan the entire catalogue under RLS.
export function saleConceptJoin(detail='vd',alias='p'){
 if(!/^[a-z]+$/.test(detail)||!/^[a-z]+$/.test(alias))throw Error('Invalid SQL alias');
 return `join lateral (
  select cp.id,cp.empresa_id,cp.codigo_interno,cp.codigo_barras,cp.nombre,cp.tipo_item,cp.unidad_medida,cp.tipo_afectacion_igv
  from productos cp where cp.id=${detail}.producto_id
  union all
  select md.id,mv.empresa_id,'ITEM-'||md.id::text,null::varchar,md.item_detallado->>'descripcion',md.item_detallado->>'tipo_item',md.presentacion_venta,md.item_detallado->>'tipo_afectacion_igv'
  from venta_detalles md join ventas mv on mv.id=md.venta_id
  where ${detail}.producto_id is null and md.id=${detail}.id and md.producto_id is null and md.item_detallado is not null
 ) ${alias} on true`;
}
export function detailedItem(item){
 if(!Object.hasOwn(item,'item_detallado'))return null;
 const d=item.item_detallado;
 if(item.producto_id||item.lote_id||!d||typeof d!=='object'||Array.isArray(d))throw fail('Ítem detallado inválido. No debe vincularse a un producto o lote.');
 const descripcion=typeof d.descripcion==='string'?d.descripcion.trim().replace(/\s+/g,' '):'';
 if(!descripcion||descripcion.length>250||/[\u0000-\u001f]/.test(descripcion))throw fail('Escribe una descripción de hasta 250 caracteres.');
 if(!['PRODUCTO','SERVICIO'].includes(d.tipo_item)||!['NIU','ZZ','KGM','LTR','MTR'].includes(d.unidad)||!['10','20','30'].includes(d.tipo_afectacion_igv))throw fail('Selecciona tipo, unidad y afectación IGV del ítem.');
 if(!['number','string'].includes(typeof item.cantidad)||!['number','string'].includes(typeof item.precio_unitario))throw fail('Cantidad y precio deben ser números.');
 const q=Number(item.cantidad),p=Number(item.precio_unitario);
 if(!Number.isFinite(q)||q<=0||q>99999999||q!==Number(q.toFixed(3))||!Number.isFinite(p)||p<=0||p>99999999.99||p!==Number(p.toFixed(2))||Math.round(q*p*100)<1||q*p>999999999999.99)throw fail('Cantidad o precio inválidos: cantidad hasta tres decimales y precio hasta dos.');
 if(Number(item.factor_unidades??1)!==1)throw fail('El ítem detallado no admite equivalencias de inventario.');
 return {descripcion,tipo_item:d.tipo_item,unidad:d.unidad,tipo_afectacion_igv:d.tipo_afectacion_igv};
}
export async function insertDetailedItem(db,saleId,item){
 const labels={NIU:'UNIDAD',ZZ:'SERVICIO',KGM:'KILOGRAMO',LTR:'LITRO',MTR:'METRO'};
 await db.query(`insert into venta_detalles(venta_id,producto_id,lote_id,cantidad,precio_unitario,costo_snapshot,total,factor_unidades,presentacion_venta,cantidad_base,item_detallado)
 values($1,null,null,$2,$3,0,$4,1,$5,$2,$6::jsonb)`,[saleId,item.cantidad,item.precio,item.line,labels[item.detalle.unidad],JSON.stringify(item.detalle)]);
}
