(()=>{
 const button=$('saleDetailedItem');if(!button)return;
 const modal=document.createElement('dialog');modal.id='detailedItemDialog';modal.className='service-dialog';
 modal.innerHTML=`<form id="detailedItemForm"><div class="service-dialog-head"><div><h2>Ítem detallado</h2><div class="muted" id="detailedItemBranch"></div></div><button class="btn secondary" type="button" data-close aria-label="Cerrar">×</button></div><div class="service-form-grid"><label>Tipo<select class="input" name="tipo_item" required><option value="PRODUCTO">Producto ocasional</option><option value="SERVICIO">Servicio / comisión</option></select></label><label>Unidad de medida<select class="input" name="unidad" required><option value="NIU">Unidad</option><option value="ZZ">Servicio</option><option value="KGM">Kilogramo</option><option value="LTR">Litro</option><option value="MTR">Metro</option></select></label><label class="service-name">Descripción<textarea class="input" name="descripcion" maxlength="250" rows="3" required placeholder="Ej. Comisión por servicio de agente"></textarea></label><label class="service-name">Afectación IGV<select class="input" name="tipo_afectacion_igv" required><option value="">Selecciona una opción</option><option value="10">Gravado — IGV 18%</option><option value="20">Exonerado</option><option value="30">Inafecto</option></select></label><label>Cantidad<input class="input" type="number" name="cantidad" min="0.001" max="99999999" step="0.001" value="1" required></label><label>Precio unitario (S/, incluye IGV)<input class="input" type="number" name="precio" min="0.01" max="99999999.99" step="0.01" required></label></div><p class="service-notice">Solo para esta venta. No crea un producto ni registra stock o costo de inventario.</p><div class="service-dialog-footer"><b id="detailedItemTotal">Total: S/ 0.00</b><button class="btn secondary" type="button" data-close>Cancelar</button><button class="btn primary" type="submit">Agregar a la venta</button></div><div class="status" role="status" id="detailedItemStatus"></div></form>`;
 document.body.append(modal);let branch=null,editing=null;
 const form=$('detailedItemForm'),field=name=>form.elements.namedItem(name),allowed=()=>state.permissions?.sales?.crear===true;
 modal.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>modal.close());
 const update=()=>{$('detailedItemTotal').textContent='Total: '+money(Math.round((Number(field('cantidad').value||0)*Number(field('precio').value||0)+Number.EPSILON)*100)/100)};form.oninput=update;
 field('tipo_item').onchange=()=>{field('unidad').value=field('tipo_item').value==='SERVICIO'?'ZZ':'NIU'};
 async function open(id=null){
  try{await window.refreshSelfPermissions?.();if(!allowed())throw Error('No tienes permiso para agregar ítems a la venta.');
   branch=state.branchId;editing=id;form.reset();$('detailedItemStatus').textContent='';$('detailedItemBranch').textContent=state.branches.find(b=>b.id===branch)?.nombre||'Sucursal actual';
   if(id){const p=productById(id);if(!p?.item_detallado)return;for(const [k,v]of Object.entries(p.item_detallado))field(k).value=v;field('cantidad').value=state.cart.get(id);field('precio').value=salePrice(id,p)}
   form.querySelector('[type="submit"]').textContent=id?'Guardar cambios':'Agregar a la venta';update();modal.showModal();field('descripcion').focus();
  }catch(e){$('saleStatus').textContent=e.message}
 }
 form.onsubmit=async event=>{event.preventDefault();
  try{await window.refreshSelfPermissions?.();if(!allowed())throw Error('No tienes permiso para vender.');if(branch!==state.branchId)throw Error('La sucursal cambió. Abre de nuevo el formulario.');
   const q=Number(field('cantidad').value),price=EDUXFACPrice.parse(field('precio').value),descripcion=field('descripcion').value.trim().replace(/\s+/g,' ');
   if(!descripcion||descripcion.length>250||!Number.isFinite(q)||q<=0||q!==Number(q.toFixed(3))||price<=0||Math.round(q*price*100)<1)throw Error('Revisa descripción, cantidad y precio.');
   const detalle={descripcion,tipo_item:field('tipo_item').value,unidad:field('unidad').value,tipo_afectacion_igv:field('tipo_afectacion_igv').value};
   if(!['10','20','30'].includes(detalle.tipo_afectacion_igv))throw Error('Selecciona la afectación IGV.');
   const id=editing||'manual-'+crypto.randomUUID(),labels={NIU:'UNIDAD',ZZ:'SERVICIO',KGM:'KILOGRAMO',LTR:'LITRO',MTR:'METRO'};
   state.productCache.set(id,{id,nombre:descripcion,precio:price,item_detallado:detalle,tipo_item:detalle.tipo_item,tipo_venta:labels[detalle.unidad],unidad_medida:labels[detalle.unidad],factor_unidades:1});state.cart.set(id,q);state.salePrices.set(id,price);renderCart();modal.close();$('saleStatus').textContent='Ítem detallado agregado. Puedes revisar la venta antes de emitir.';
  }catch(e){$('detailedItemStatus').textContent=e.message}
 };
 button.onclick=()=>open();$('cart').addEventListener('click',event=>{const edit=event.target.closest('[data-detailed-edit]');if(edit)void open(edit.dataset.detailedEdit)});
 window.addEventListener('eduxfac-permissions-changed',()=>{button.disabled=!allowed();if(!allowed())modal.close()});$('branch').addEventListener('change',()=>modal.close());
})();
