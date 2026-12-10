(()=>{
 const section=$('services');if(!section)return;
 let catalog=[],catalogRequest=0,pickerRequest=0,editing=null,editorBranch=null,saving=false,pickerRows=[],catalogTimer=null,pickerTimer=null;
 const permission=action=>state.permissions?.services?.ver===true&&state.permissions.services[action]===true;
 const canCost=()=>{const branch=state.branches.find(b=>b.id===state.branchId);return ['Administrador','Almacén'].includes(branch?.rol)||state.permissions?.financialCost?.ver===true};
 const branchName=()=>state.branches.find(b=>b.id===state.branchId)?.nombre||'Sucursal actual';
 const url=(manage,q='')=>(manage?'/api/admin/services':'/api/services')+'?sucursal_id='+encodeURIComponent(state.branchId)+'&q='+encodeURIComponent(q);
 section.innerHTML=`<div class="top"><div><h2 style="margin:0">Servicios</h2><div class="muted" id="serviceBranchLabel"></div></div><button id="serviceCreate" type="button" class="btn primary">+ Crear servicio</button></div><div class="card service-catalog-card"><div class="service-catalog-toolbar"><input id="serviceCatalogSearch" class="input" type="search" placeholder="Buscar por nombre o código"><select id="serviceCatalogState" class="input" aria-label="Estado de servicios"><option value="all">Todos los estados</option><option value="active">Activos</option><option value="inactive">Inactivos</option></select><button id="serviceReload" type="button" class="btn secondary">Actualizar</button></div><div class="service-notice">Los servicios no tienen stock, lotes ni vencimiento. Los insumos utilizados se registran por separado.</div><div id="serviceCatalogStatus" role="status" class="status"></div><div class="service-table-wrap"><table><thead><tr><th>Código</th><th>Servicio</th><th>Precio</th><th data-service-cost>Costo</th><th>Estado</th><th>Acciones</th></tr></thead><tbody id="serviceCatalogRows"></tbody></table></div></div>`;
 const picker=document.createElement('dialog');picker.id='servicePicker';picker.className='service-dialog service-picker';
 picker.innerHTML=`<div class="service-dialog-head"><div><h2>Agregar servicios a la venta</h2><div class="muted" id="servicePickerBranch"></div></div><button type="button" class="btn secondary" data-service-close aria-label="Cerrar servicios">×</button></div><input id="servicePickerSearch" class="input" type="search" placeholder="Buscar servicio..." autocomplete="off"><p id="servicePickerStatus" class="muted" role="status"></p><div id="servicePickerRows" class="service-picker-rows"></div><div class="service-dialog-footer"><span class="muted">Productos y servicios en una misma venta.</span><button type="button" class="btn secondary" data-service-close>Cerrar</button></div>`;
 const editor=document.createElement('dialog');editor.id='serviceEditor';editor.className='service-dialog';
 editor.innerHTML=`<form id="serviceForm"><div class="service-dialog-head"><div><h2 id="serviceEditorTitle">Crear servicio</h2><div id="serviceEditorBranch" class="muted"></div></div><button type="button" class="btn secondary" data-service-close aria-label="Cerrar formulario">×</button></div><div class="service-form-grid"><label class="service-name">Nombre del servicio<input name="nombre" class="input" maxlength="180" required autocomplete="off" placeholder="Ej. Toma de presión"></label><label>Precio de venta (S/)<input name="precio" class="input" type="number" min="0.01" max="99999999.99" step="0.01" required></label><label id="serviceCostField">Costo por servicio (S/) <small>Opcional</small><input name="costo_servicio" class="input" type="number" min="0" max="99999999.99" step="0.00000001" value="0"></label><label class="service-name">Afectación IGV<select name="tipo_afectacion_igv" class="input" required><option value="">Selecciona una opción</option><option value="10">Gravado — IGV 18%</option><option value="20">Exonerado</option><option value="30">Inafecto</option></select></label></div><div class="service-notice">Disponible en esta sucursal. No requiere inventario.</div><div id="serviceEditorStatus" role="status" class="status"></div><div class="service-dialog-footer"><button type="button" class="btn secondary" data-service-close>Cancelar</button><button id="serviceSave" type="submit" class="btn primary">Guardar servicio</button></div></form>`;
 document.body.append(picker,editor);
 const field=name=>editor.querySelector('[name="'+name+'"]');
 function closePicker(){pickerRequest++;picker.close();$('saleServices').focus()}
 function closeEditor(){if(saving)return;editor.close();$('serviceCreate').focus()}
 picker.querySelectorAll('[data-service-close]').forEach(b=>b.onclick=closePicker);
 editor.querySelectorAll('[data-service-close]').forEach(b=>b.onclick=closeEditor);
 editor.addEventListener('cancel',event=>{if(saving)event.preventDefault()});
 picker.addEventListener('close',()=>pickerRequest++);
 function paintCatalog(){
  const filter=$('serviceCatalogState').value,rows=catalog.filter(p=>filter==='all'||(filter==='active')===p.activo),cost=canCost();
  section.querySelector('[data-service-cost]').hidden=!cost;
  $('serviceCreate').disabled=!permission('crear');
  $('serviceCatalogRows').innerHTML=rows.map(p=>`<tr><td>${esc(p.codigo_interno)}</td><td><b>${esc(p.nombre)}</b><br><span class="service-badge">SERVICIO</span></td><td><b>${money(p.precio)}</b></td><td ${cost?'':'hidden'}>${p.costo_servicio===undefined?'—':money(p.costo_servicio)}</td><td><span class="service-state ${p.activo?'':'inactive'}">${p.activo?'Activo':'Inactivo'}</span></td><td><div class="service-actions"><button type="button" class="btn secondary" data-service-edit="${esc(p.id)}" ${permission('editar')?'':'disabled'}>Editar</button><button type="button" class="btn secondary" data-service-status="${esc(p.id)}" ${permission('editar')?'':'disabled'}>${p.activo?'Desactivar':'Reactivar'}</button></div></td></tr>`).join('')||`<tr><td colspan="6" class="muted">No hay servicios. Crea el primero con “Crear servicio”.</td></tr>`;
  $('serviceCatalogRows').querySelectorAll('[data-service-edit]').forEach(b=>b.onclick=()=>openEditor(catalog.find(p=>p.id===b.dataset.serviceEdit)));
  $('serviceCatalogRows').querySelectorAll('[data-service-status]').forEach(b=>b.onclick=()=>changeStatus(catalog.find(p=>p.id===b.dataset.serviceStatus),b));
 }
 async function loadCatalog(){
  const request=++catalogRequest,branch=state.branchId;catalog=[];paintCatalog();$('serviceBranchLabel').textContent=branchName()+' · Crea y administra los servicios de esta sucursal';$('serviceCatalogStatus').textContent='Cargando servicios...';
  try{const rows=await api(url(true,$('serviceCatalogSearch').value.trim()));if(request!==catalogRequest||branch!==state.branchId)return;catalog=rows;paintCatalog();$('serviceCatalogStatus').textContent=rows.length+' servicio(s)';}
  catch(e){if(request===catalogRequest)$('serviceCatalogStatus').textContent=e.message}
 }
 function openEditor(service=null){
  if(!permission(service?'editar':'crear'))return showAppNotice('No tienes permiso para administrar servicios.');
  editing=service;editorBranch=state.branchId;$('serviceForm').reset();
  $('serviceEditorTitle').textContent=service?'Editar servicio':'Crear servicio';$('serviceEditorBranch').textContent=branchName();$('serviceEditorStatus').textContent='';
  field('nombre').value=service?.nombre||'';field('precio').value=service?.precio??'';field('costo_servicio').value=service?.costo_servicio??0;field('tipo_afectacion_igv').value=service?.tipo_afectacion_igv||'';
  $('serviceCostField').hidden=!canCost();editor.showModal();field('nombre').focus();
 }
 $('serviceForm').onsubmit=async event=>{
  event.preventDefault();if(saving)return;
  const branch=editorBranch,service=editing,action=service?'editar':'crear';
  saving=true;$('serviceSave').disabled=true;$('serviceEditorStatus').textContent='Guardando...';
  try{
   await window.refreshSelfPermissions?.();if(!permission(action))throw Error('No tienes permiso para guardar servicios.');if(branch!==state.branchId)throw Error('La sucursal cambió. Abre de nuevo el formulario.');
   const body={sucursal_id:branch,nombre:field('nombre').value.trim(),precio:field('precio').value,tipo_afectacion_igv:field('tipo_afectacion_igv').value};if(canCost())body.costo_servicio=field('costo_servicio').value||'0';
   await api('/api/admin/services'+(service?'/'+encodeURIComponent(service.id):''),{method:service?'PUT':'POST',body:JSON.stringify(body)});
   editor.close();if(branch===state.branchId){await loadCatalog();$('serviceCatalogStatus').textContent='✓ Servicio '+(service?'actualizado.':'creado.');$('serviceCreate').focus();}
  }catch(e){$('serviceEditorStatus').textContent=e.message}
  finally{saving=false;$('serviceSave').disabled=false}
 };
 async function changeStatus(service,button){
  if(!service||!permission('editar'))return;const branch=state.branchId,active=!service.activo;
  if(!await showAppConfirm((active?'¿Reactivar ':'¿Desactivar ')+service.nombre+'?'+(active?'':' Se conservará el historial de ventas.')))return;
  if(branch!==state.branchId)return;button.disabled=true;
  try{await api('/api/admin/services/'+encodeURIComponent(service.id)+'/status',{method:'PUT',body:JSON.stringify({sucursal_id:branch,activo:active})});if(branch===state.branchId)await loadCatalog();}
  catch(e){$('serviceCatalogStatus').textContent=e.message;button.disabled=false}
 }
 async function loadPicker(){
  const request=++pickerRequest,branch=state.branchId;pickerRows=[];$('servicePickerRows').replaceChildren();$('servicePickerStatus').textContent='Buscando servicios...';
  try{
   const rows=await api(url(false,$('servicePickerSearch').value.trim()));if(request!==pickerRequest||branch!==state.branchId||!picker.open)return;
   pickerRows=rows;$('servicePickerStatus').textContent=rows.length?rows.length+' servicio(s) disponible(s)':'No hay servicios activos. Puedes crearlos en el módulo Servicios.';
   $('servicePickerRows').innerHTML=rows.map(p=>`<article class="service-option"><span class="service-option-icon" aria-hidden="true">✚</span><div><b>${esc(p.nombre)}</b><small>${esc(p.codigo_interno)} · Servicio${p.costo_servicio!==undefined?' · Costo '+money(p.costo_servicio):''}</small></div><div class="service-option-price"><b>${money(p.precio)}</b><button type="button" class="btn primary" data-service-add="${esc(p.id)}">+ Agregar</button></div></article>`).join('');
   $('servicePickerRows').querySelectorAll('[data-service-add]').forEach(b=>b.onclick=()=>{
    if(request!==pickerRequest||branch!==state.branchId||state.permissions?.sales?.crear!==true)return;
    const service=pickerRows.find(p=>p.id===b.dataset.serviceAdd);if(!service)return;
    rememberProducts([{...service,tipo_venta:'SERVICIO',has_equivalencias:false,factor_unidades:1}]);picker.close();void add(service.id);
   });
  }catch(e){if(request===pickerRequest)$('servicePickerStatus').textContent=e.message}
 }
 async function openPicker(){
  try{await window.refreshSelfPermissions?.();if(state.permissions?.sales?.crear!==true)throw Error('No tienes permiso para agregar servicios a la venta.');$('servicePickerSearch').value='';$('servicePickerBranch').textContent='Sucursal: '+branchName();picker.showModal();$('servicePickerSearch').focus();await loadPicker();}
  catch(e){$('saleStatus').textContent=e.message}
 }
 $('serviceCreate').onclick=()=>openEditor();$('serviceReload').onclick=loadCatalog;$('serviceCatalogState').onchange=paintCatalog;
 $('serviceCatalogSearch').oninput=()=>{catalogRequest++;catalog=[];paintCatalog();clearTimeout(catalogTimer);catalogTimer=setTimeout(loadCatalog,180)};
 $('servicePickerSearch').oninput=()=>{pickerRequest++;$('servicePickerRows').replaceChildren();clearTimeout(pickerTimer);pickerTimer=setTimeout(loadPicker,180)};
 $('saleServices').onclick=openPicker;
 window.addEventListener('eduxfac-permissions-changed',()=>{const allowed=state.permissions?.sales?.crear===true;$('saleServices').disabled=!allowed;if(!allowed&&picker.open)closePicker();if(editor.open&&!permission(editing?'editar':'crear')&&!saving)editor.close();if(section.classList.contains('active'))paintCatalog()});
 $('branch').addEventListener('change',()=>{catalogRequest++;pickerRequest++;catalog=[];pickerRows=[];clearTimeout(catalogTimer);clearTimeout(pickerTimer);picker.close();if(!saving)editor.close();$('serviceCatalogSearch').value='';if(section.classList.contains('active'))void loadCatalog()});
 window.eduxfacServices={loadCatalog,openPicker};
})();
