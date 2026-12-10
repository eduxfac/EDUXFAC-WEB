import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
test('requests use the receiving branch catalog in independent mode',async()=>{
 const nodes=new Map([['irOrigin',{value:'source-branch'}],['irProduct',{}],['irCreate',{}]]),urls=[];
 const c={state:{branchId:'receiving-branch',catalogoPorSucursal:true},$:id=>nodes.get(id),esc:x=>x,api:async url=>{urls.push(url);return [{id:'receiving-product',codigo_interno:'P15',nombre:'Local product'}];}};
 vm.createContext(c);vm.runInContext(html.slice(html.indexOf('async function loadRequestProducts(){'),html.indexOf('async function loadTransfers(){')),c);
 await c.loadRequestProducts();assert(urls[0].includes('sucursal_id=receiving-branch'));assert(nodes.get('irProduct').innerHTML.includes('receiving-product'));
 c.state.catalogoPorSucursal=false;await c.loadRequestProducts();assert(urls[1].includes('sucursal_id=source-branch'));
});
test('code generation supports local codes and ignores a response after branch switching',async()=>{
 const nodes=new Map();const el=id=>{if(!nodes.has(id))nodes.set(id,{value:'',readOnly:true});return nodes.get(id);};let resolve;
 const c={state:{branchId:'A'},$:el,productEquivalences:[],renderProductEquivalences(){},api:()=>new Promise(r=>resolve=r)};
 vm.createContext(c);vm.runInContext(html.slice(html.indexOf('async function clearProductForm(){'),html.indexOf('async function loadCatalogs(){')),c);
 let pending=c.clearProductForm();resolve({codigo_interno:'P000001',catalogo_por_sucursal:true});await pending;assert.equal(el('paCode').value,'P000001');assert.equal(el('paCode').readOnly,false);
 pending=c.clearProductForm();c.state.branchId='B';resolve({codigo_interno:'P009999',catalogo_por_sucursal:true});await pending;assert.notEqual(el('paCode').value,'P009999');
});
