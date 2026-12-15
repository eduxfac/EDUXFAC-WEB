import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
function fixture(){
 const elements=new Map();
 function element(id){if(!elements.has(id)){const classes=new Set();elements.set(id,{value:'',hidden:false,disabled:false,textContent:'',classList:{toggle(name,hidden){hidden?classes.add(name):classes.delete(name);},contains:name=>classes.has(name)},replaceChildren(...options){this.value=options[0]?.value||'';},querySelector(selector){return element(selector.slice(1));}});}return elements.get(id);}
 const box=element('box'),window={},calls=[],lot={id:'lot',numero_lote:'LOTE PRUEBA',cantidad_disponible:'12.000',costo_unitario:'4.29'};
 const context=vm.createContext({window,document:{createElement:()=>box,querySelector:()=>({before(){}})},Option:function(text,value){return {text,value};}});
 vm.runInContext(readFileSync(new URL('../public/purchase-cost-edit.js',import.meta.url),'utf8'),context);
 let branch='A',admin=true,confirm=async()=>true;
 const editor=window.createPurchaseCostEditor({branch:()=>branch,isAdmin:()=>admin,confirm:(...args)=>confirm(...args),refresh:async()=>{},api:async(url,options)=>{calls.push({url,options});if(options){lot.costo_unitario=JSON.parse(options.body).costo_unitario;return {changed:true};}return {lots:[{...lot}]};}});
 return {editor,el:element,box,calls,setBranch:value=>branch=value,setAdmin:value=>admin=value,setConfirm:value=>confirm=value,select:()=>editor.selectProduct({id:'product',nombre:'Producto sintético'})};
}
test('editor oculta la corrección a no administradores y conserva 1.025 al guardar',async()=>{
 const f=fixture();f.setAdmin(false);f.select();assert(f.box.classList.contains('hidden'));await f.el('paLoadCosts').onclick();assert.equal(f.calls.length,0);
 f.setAdmin(true);f.select();assert(!f.box.classList.contains('hidden'));await f.el('paLoadCosts').onclick();
 f.el('paCostValue').value='1.025';f.el('paCostReason').value='Corregir inventario inicial';await f.el('paCostSave').onclick();
 const writes=f.calls.filter(c=>c.options);assert.equal(writes.length,1);const body=JSON.parse(writes[0].options.body);assert.equal(body.costo_unitario,'1.025');assert.equal(body.stock_anterior,'12.000');assert.equal(body.costo_anterior,'4.29');assert.match(f.el('paCostStatus').textContent,/guardado correctamente/);
});
test('cambio de sucursal durante confirmación impide guardar; doble clic produce un solo envío',async()=>{
 const f=fixture();f.select();await f.el('paLoadCosts').onclick();f.el('paCostValue').value='3.40';f.el('paCostReason').value='Corrección sintética';
 let resolve;f.setConfirm(()=>new Promise(r=>resolve=r));const first=f.el('paCostSave').onclick();await f.el('paCostSave').onclick();f.setBranch('B');resolve(true);await first;assert.equal(f.calls.filter(c=>c.options).length,0);
 f.setBranch('A');f.select();await f.el('paLoadCosts').onclick();f.el('paCostValue').value='3.40';f.el('paCostReason').value='Corrección sintética';const second=f.el('paCostSave').onclick();await f.el('paCostSave').onclick();resolve(true);await second;assert.equal(f.calls.filter(c=>c.options).length,1);
});
test('cancelar o cerrar formulario impide guardar',async()=>{
 const f=fixture();f.select();await f.el('paLoadCosts').onclick();f.el('paCostValue').value='1.025';f.el('paCostReason').value='Corrección sintética';f.setConfirm(async()=>false);await f.el('paCostSave').onclick();assert.equal(f.calls.filter(c=>c.options).length,0);
 f.editor.clear();assert(f.box.classList.contains('hidden'));await f.el('paCostSave').onclick();assert.equal(f.calls.filter(c=>c.options).length,0);
});
