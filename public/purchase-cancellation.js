(()=>{
 window.purchaseCancellationDetail=data=>{
  if(data.tipo!=='purchases')return;
  const d=data.documento,host=$('reportDocumentContent'),section=document.createElement('section');
  section.className='card';section.style.margin='12px 0';
  if(d.anulada_at){
   section.innerHTML='<h4>COMPRA ANULADA</h4><p>Esta compra conserva sus detalles originales y está excluida de las compras vigentes.</p><p><b>Fecha:</b> '+esc(new Date(d.anulada_at).toLocaleString('es-PE',{timeZone:'America/Lima'}))+'<br><b>Administrador:</b> '+esc(d.usuario_anulacion||'Registrado')+'<br><b>Motivo:</b> '+esc(d.motivo_anulacion)+'</p>';
   host.prepend(section);return;
  }
  if(!data.puede_anular)return;
  section.innerHTML='<button class="btn" style="background:#b42318;color:#fff;font-weight:700" type="button" data-cancel-start>Anular compra</button><form class="hidden" data-cancel-form><h4>Anular compra · '+esc([d.serie,d.numero].filter(Boolean).join('-'))+'</h4><p><b>'+esc(d.sucursal)+' · '+esc(d.proveedor||'Sin proveedor')+' · '+esc(money(d.total))+'</b></p><p>Se retirarán del inventario las unidades de esta compra. El documento quedará como ANULADO, con tu nombre, fecha y motivo. Los precios de venta se conservan. Si el lote tiene ventas, transferencias o ajustes posteriores, la anulación se bloqueará.</p><label>Motivo de anulación<textarea class="input" name="motivo" required minlength="5" maxlength="1000" rows="3" placeholder="Explica por qué se anula esta compra"></textarea></label><p><label><input type="checkbox" required> Confirmo que deseo anular esta compra en '+esc(d.sucursal)+'.</label></p><button class="btn" style="background:#b42318;color:#fff;font-weight:700" type="submit">Confirmar anulación</button> <button class="btn secondary" type="button" data-cancel-back>Volver</button><p role="status" data-cancel-status></p></form>';
  host.prepend(section);
  const start=section.querySelector('[data-cancel-start]'),form=section.querySelector('form'),status=section.querySelector('[data-cancel-status]'),submit=form.querySelector('[type=submit]');
  start.onclick=()=>{form.classList.remove('hidden');start.classList.add('hidden');form.elements.motivo.focus()};
  section.querySelector('[data-cancel-back]').onclick=()=>{form.classList.add('hidden');start.classList.remove('hidden')};
  let saving=false;
  form.onsubmit=async event=>{
   event.preventDefault();if(saving||!form.reportValidity())return;
   const motivo=form.elements.motivo.value.trim();if(motivo.length<5){status.textContent='Escribe un motivo de al menos 5 caracteres.';return}
   saving=true;submit.disabled=true;status.textContent='Anulando compra...';
   try{
    await api('/api/purchases/'+encodeURIComponent(d.id)+'/cancel',{method:'POST',body:JSON.stringify({motivo})});
    await showReportDocument('purchases',d.id);
    showToast('success','Compra anulada. El inventario se actualizó y la constancia quedó guardada.');
    await Promise.allSettled([loadPurchaseHistory(),loadProducts(),loadDashboard(),loadAlerts(),...(reportCenterType==='purchases'?[loadReportCenter()]:[])]);
   }catch(error){status.textContent=error.message;}
   finally{saving=false;submit.disabled=false;}
  };
 };
})();
