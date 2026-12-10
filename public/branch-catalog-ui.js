(()=>{
 const el=id=>document.getElementById(id),destination=el('trDestination'),source=el('trProduct');
 if(!destination||!source)return;
 const label=document.createElement('label');label.hidden=true;label.id='trDestinationProductLabel';label.textContent='Producto equivalente en la sucursal destino';
 const select=document.createElement('select');select.id='trDestinationProduct';select.className='input';label.append(select);
 const note=document.createElement('small');note.textContent='Selecciona el producto del otro local. Conserva su código, precio e inventario.';label.append(note);source.parentElement.after(label);
 let revision=0;
 async function refresh(){
  const current=++revision,branch=state.branchId,dest=destination.value;
  select.replaceChildren(new Option('Selecciona el producto de destino',''));select.disabled=true;label.hidden=true;
  if(!branch||!dest)return;
  try{const q=new URLSearchParams({sucursal_origen_id:branch,sucursal_destino_id:dest});const data=await api('/api/transfers/destination-products?'+q);
   if(current!==revision||branch!==state.branchId||dest!==destination.value)return;
   if(!data.catalogo_por_sucursal)return;
   label.hidden=false;for(const p of data.productos)select.add(new Option(p.codigo_interno+' · '+p.nombre+' · '+(p.unidad_medida||''),p.id));select.disabled=false;
   if(!data.productos.length){select.disabled=true;select.options[0].text='El destino no tiene productos registrados.';}
  }catch(error){if(current===revision)el('trStatus').textContent=error.message;}
 }
 destination.addEventListener('change',refresh);source.addEventListener('change',()=>{select.value='';});
 new MutationObserver(refresh).observe(destination,{childList:true});
 el('branch')?.addEventListener('change',refresh);
 refresh();
})();
