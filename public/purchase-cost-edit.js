(function(){
 'use strict';
 window.createPurchaseCostEditor=function({api,branch,isAdmin,canEdit,confirm,refresh}){
  const allowed=canEdit||isAdmin;
  const box=document.createElement('section');box.id='paPurchaseCost';box.className='equiv-box hidden';
  box.innerHTML='<h4>Precio de compra</h4><p>Corrige el costo del lote en esta sucursal. Se conserva el stock y el historial de compras y ventas.</p><button type="button" class="btn secondary" id="paLoadCosts">Modificar precio de compra</button><div id="paCostFields" hidden><label>Lote<select id="paCostLot" class="input"></select></label><p id="paCostCurrent"></p><label>Nuevo precio de compra por unidad (S/)<input id="paCostValue" class="input" type="number" min="0" max="999999999" step="0.00000001" inputmode="decimal"></label><label>Motivo de la corrección<input id="paCostReason" class="input" maxlength="500"></label><button id="paCostSave" type="button" class="btn primary">Guardar precio de compra</button></div><p id="paCostStatus" role="status" aria-live="polite"></p>';
  const home=document.querySelector('#paFormCard .equiv-box');home.before(box);
  let costDialog=null;
  const el=id=>box.querySelector('#'+id),fields=el('paCostFields'),status=el('paCostStatus'),save=el('paCostSave');
  let selected=null,lots=[],loading=false;
  function valid(context){return selected===context&&branch()===context.branch&&allowed();}
  const displayCost=value=>String(value??'').replace(/(\.\d*?)0+$/,'$1').replace(/\.$/,'');
  function showLot(){const lot=lots.find(l=>l.id===el('paCostLot').value);el('paCostCurrent').textContent=lot?'Costo actual: S/ '+displayCost(lot.costo_unitario)+' · Stock: '+lot.cantidad_disponible:'';el('paCostValue').value=displayCost(lot?.costo_unitario);save.disabled=!lot;}
  async function load(context){
   if(!valid(context))return;
   const data=await api('/api/admin/products/'+encodeURIComponent(context.product)+'/purchase-cost?sucursal_id='+encodeURIComponent(context.branch));
   if(!valid(context))return;
   lots=data.lots||[];el('paCostLot').replaceChildren(...lots.map(l=>new Option((l.numero_lote||'Sin lote')+' · Stock '+l.cantidad_disponible,l.id)));fields.hidden=!lots.length;showLot();
   if(!lots.length)status.textContent='No hay lotes con stock disponible para corregir.';
  }
  el('paLoadCosts').onclick=async()=>{const context=selected;if(!context||loading||!valid(context))return;status.textContent='Cargando lotes…';try{loading=true;await load(context);if(valid(context)&&lots.length)status.textContent='';}catch(e){if(valid(context))status.textContent=e.message;}finally{loading=false;}};
  el('paCostLot').onchange=showLot;
  save.onclick=async()=>{
   const context=selected,lot=lots.find(l=>l.id===el('paCostLot').value);if(!context||!lot||loading||!valid(context))return;
   const cost=el('paCostValue').value,reason=el('paCostReason').value.trim();
   if(!/^\d+(?:\.\d{1,8})?$/.test(cost)||Number(cost)<=0||Number(cost)>999999999){status.textContent='Ingresa un precio mayor que cero con hasta 8 decimales.';return;}
   if(reason.length<3){status.textContent='Describe el motivo de la corrección.';return;}
   loading=true;save.disabled=true;
   try{
    const standalone=costDialog?.open;
    if(standalone)costDialog.close();
    const confirmed=await confirm('¿Guardar precio de compra?\n\n'+context.name+'\nLote: '+lot.numero_lote+'\nS/ '+lot.costo_unitario+' → S/ '+cost+' por unidad');
    if(standalone&&valid(context))costDialog.showModal();
    if(!confirmed)return;
    if(!valid(context))return;
    const result=await api('/api/admin/products/'+encodeURIComponent(context.product)+'/purchase-cost',{method:'PUT',body:JSON.stringify({sucursal_id:context.branch,lote_id:lot.id,costo_unitario:cost,costo_anterior:lot.costo_unitario,stock_anterior:lot.cantidad_disponible,motivo:reason})});
    if(!valid(context))return;
    status.textContent=result.changed?'Precio de compra guardado correctamente.':'El precio de compra ya tiene ese valor.';
    el('paCostReason').value='';await load(context);await refresh();
   }catch(e){if(valid(context))status.textContent=e.message;}
   finally{loading=false;save.disabled=false;}
  };
  return {selectProduct(product){if(costDialog){costDialog.close();home.before(box);}selected=product&&allowed()?{product:product.id,name:product.nombre,branch:branch()}:null;box.classList.toggle('hidden',!selected);fields.hidden=true;lots=[];status.textContent='';el('paCostValue').value='';el('paCostReason').value='';},
   open(product){this.selectProduct(product);if(!selected)return;if(!costDialog){costDialog=document.createElement('dialog');costDialog.id='purchaseCostDialog';costDialog.style.cssText='width:min(620px,94vw);max-height:90vh;overflow:auto;border:1px solid #d8e7ff;border-radius:14px;padding:24px';costDialog.innerHTML='<h3 id="purchaseCostTitle"></h3><button type="button" class="btn secondary" id="purchaseCostClose">Cerrar</button>';costDialog.setAttribute('aria-labelledby','purchaseCostTitle');document.body.appendChild(costDialog);costDialog.querySelector('#purchaseCostClose').onclick=()=>this.clear();costDialog.addEventListener('cancel',()=>this.clear());}costDialog.querySelector('#purchaseCostTitle').textContent=product.nombre;costDialog.querySelector('#purchaseCostClose').before(box);costDialog.showModal();el('paLoadCosts').click();},
   clear(){this.selectProduct(null);}};
 };
})();
