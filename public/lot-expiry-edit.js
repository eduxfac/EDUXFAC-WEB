(function(){
 'use strict';
 window.createLotExpiryEditor=function({api,branch,isAdmin,canEdit,confirm,refresh}){
  const allowed=canEdit||isAdmin;
  const box=document.createElement('dialog');
  box.id='lotExpiryDialog';box.setAttribute('aria-labelledby','lotExpiryTitle');
  box.style.cssText='width:min(560px,94vw);max-height:90vh;overflow:auto;border:1px solid #d8e7ff;border-radius:14px;padding:24px';
  box.innerHTML='<h3 id="lotExpiryTitle">Corregir vencimiento</h3><p id="lotExpiryProduct"></p><p>Selecciona el lote y verifica la fecha en el envase. La corrección conserva cantidades y costos.</p><form id="lotExpiryForm"><label>Lote<select id="lotExpiryLot" class="input" required></select></label><p id="lotExpiryCurrent"></p><label>Nueva fecha de vencimiento<input id="lotExpiryValue" class="input" type="date" min="0001-01-01" max="9999-12-31" required></label><label>Motivo de la corrección<input id="lotExpiryReason" class="input" maxlength="500" required></label><p id="lotExpiryStatus" role="status" aria-live="polite"></p><div style="display:flex;gap:10px;margin-top:16px"><button id="lotExpirySave" class="btn primary" type="submit" disabled>Guardar vencimiento</button><button id="lotExpiryClose" class="btn secondary" type="button">Cerrar</button></div></form>';
  document.body.appendChild(box);
  const el=id=>box.querySelector('#'+id),status=el('lotExpiryStatus'),save=el('lotExpirySave');
  let context=null,lots=[],busy=false;
  const valid=c=>c&&context===c&&branch()===c.branch&&allowed();
  function clear(){context=null;lots=[];box.close();}
  function showLot(){const lot=lots.find(l=>l.id===el('lotExpiryLot').value);el('lotExpiryCurrent').textContent=lot?'Fecha actual: '+(lot.fecha_vencimiento||'Sin registro')+' · Stock: '+lot.cantidad_disponible:'';el('lotExpiryValue').value=lot?.fecha_vencimiento||'';save.disabled=!lot||busy;}
  el('lotExpiryLot').onchange=()=>{showLot();status.textContent='';};
  el('lotExpiryClose').onclick=clear;box.addEventListener('cancel',clear);
  el('lotExpiryForm').onsubmit=async e=>{
   e.preventDefault();const c=context,lot=lots.find(l=>l.id===el('lotExpiryLot').value);
   if(!valid(c)||!lot||busy)return;
   const date=el('lotExpiryValue').value,reason=el('lotExpiryReason').value.trim();
   if(!date||!reason){status.textContent='Completa la nueva fecha y el motivo.';return;}
   if(date===lot.fecha_vencimiento){status.textContent='La nueva fecha es igual a la fecha actual.';return;}
   busy=true;save.disabled=true;
   try{
    box.close();
    const confirmed=await confirm('¿Corregir vencimiento?\n'+c.name+'\nLote: '+(lot.numero_lote||'Sin número')+'\n'+(lot.fecha_vencimiento||'Sin registro')+' → '+date+'\nMotivo: '+reason);
    if(!valid(c))return;
    box.showModal();
    if(!confirmed)return;
    status.textContent='Guardando corrección…';
    await api('/api/inventory/lots/'+encodeURIComponent(lot.id)+'/expiry',{method:'PATCH',body:JSON.stringify({sucursal_id:c.branch,fecha_anterior:lot.fecha_vencimiento,fecha_vencimiento:date,motivo:reason})});
    if(!valid(c))return;
    lot.fecha_vencimiento=date;showLot();el('lotExpiryReason').value='';status.textContent='Vencimiento corregido. El cambio quedó registrado en auditoría.';
    await refresh();
   }catch(error){if(valid(c)){status.textContent=error.message;if(error.status===409){lots=[];save.disabled=true;}}}
   finally{busy=false;if(valid(c))save.disabled=!lots.length;}
  };
  return {clear,async open(product){
   if(!allowed()||busy)return;
   const c={product:product.id,name:product.nombre,branch:branch()};context=c;lots=[];
   el('lotExpiryProduct').textContent=product.nombre;el('lotExpiryLot').replaceChildren();el('lotExpiryValue').value='';el('lotExpiryReason').value='';el('lotExpiryCurrent').textContent='';save.disabled=true;status.textContent='Cargando lotes…';if(!box.open)box.showModal();
   try{
    const data=await api('/api/inventory/products/'+encodeURIComponent(c.product)+'/lots?sucursal_id='+encodeURIComponent(c.branch));
    if(!valid(c))return;
    lots=data;el('lotExpiryLot').replaceChildren(...lots.map(l=>new Option((l.numero_lote||'Sin número')+' · Vence: '+(l.fecha_vencimiento||'Sin registro')+' · Stock: '+l.cantidad_disponible,l.id)));
    showLot();status.textContent=lots.length?'':'El producto no tiene lotes registrados.';
   }catch(error){if(valid(c))status.textContent=error.message;}
  }};
 };
})();
