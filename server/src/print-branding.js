// Print-only presentation metadata. Never used for XML, numbering or signing.
export function printBranding(company={}){
 const vis=company.documentos_config?.visibilidad||{};
 const text=v=>String(v??'').trim();
 const address=[company.direccion_fiscal,company.distrito,company.provincia,company.departamento].map(text).filter(Boolean).join(' - ');
 return {
  nombre_comercial:text(company.nombre_comercial),
  actividad:vis.slogan===false?'':text(company.slogan),
  telefono:vis.telefono===true?text(company.telefono):'',
  direccion_principal:vis.direccion===false?'':address
 };
}
