const choices={
 TODOS:{label:'Todos los comprobantes',types:null},
 FACTURACION:{label:'Boletas y facturas',types:['BOLETA','FACTURA','03','01']},
 BOLETA:{label:'Solo boletas',types:['BOLETA','03']},
 FACTURA:{label:'Solo facturas',types:['FACTURA','01']},
 ORDEN:{label:'Solo órdenes',types:['ORDEN']},
 COTIZACION:{label:'Solo cotizaciones',types:['COTIZACION']}
};
export function salesDocumentFilter(value='TODOS'){
 if(typeof value!=='string'||!Object.hasOwn(choices,value))throw Object.assign(Error('Tipo de comprobante inválido.'),{status:400});
 const choice=choices[value];
 return {value,label:choice.label,sql:choice.types?" and upper(trim(v.tipo_comprobante)) in ("+choice.types.map(t=>"'"+t+"'").join(',')+")":''};
}
