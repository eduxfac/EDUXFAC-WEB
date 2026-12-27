import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {createFixture,ids} from './helpers/initial-inventory-template-fixture.js';

test('Sale details and recent sales show exact net amounts after returns',async t=>{
 const f=await createFixture();t.after(()=>f.close());
 async function sale(total,lines){
  const id=(await f.query('insert into ventas(empresa_id,sucursal_id,usuario_id,subtotal,total) values($1,$2,$3,$4,$4) returning id',[ids.empresaA,ids.sucursalA,ids.usuarioA,total])).rows[0].id;
  const details=[];
  for(const [qty,price,cost,net] of lines)details.push((await f.query('insert into venta_detalles(venta_id,producto_id,cantidad,precio_unitario,costo_snapshot,total,importe_neto,cantidad_base) values($1,$2,$3,$4,$5,$3::numeric*$4::numeric,$6,$3) returning id',[id,ids.productoA,qty,price,cost,net])).rows[0].id);
  return {id,details};
 }
 async function refund(s,detail,qty,amount){
  const d=(await f.query("insert into devoluciones_venta(venta_id,empresa_id,sucursal_id,tipo,motivo,metodo_reembolso,monto,usuario_id) values($1,$2,$3,'PARCIAL','Prueba aislada','Efectivo',$4,$5) returning id",[s.id,ids.empresaA,ids.sucursalA,amount,ids.usuarioA])).rows[0].id;
  await f.query('insert into devolucion_venta_detalles(devolucion_id,venta_detalle_id,cantidad,cantidad_base,monto) values($1,$2,$3,$3,$4)',[d,detail,qty,amount]);
  await f.query("update ventas set estado='DEVOLUCION_PARCIAL' where id=$1",[s.id]);
 }
 const s=await sale(26.9,[[1,14.9,9.38,14.9],[4,3,1.89,12]]);
 await refund(s,s.details[0],1,14.9);
 const detail=await f.request('/api/sales/'+s.id+'/receipt?view=detail',{token:f.tokenA});assert.equal(detail.status,200);
 assert.equal(Number(detail.data.venta.total),26.9);
 assert.equal(Number(detail.data.venta.total_original),26.9);
 assert.equal(Number(detail.data.venta.total_devuelto),14.9);
 assert.equal(Number(detail.data.venta.total_neto),12);
 const returned=detail.data.items.find(i=>i.venta_detalle_id===s.details[0]);
 assert.equal(returned.total_neto,0);assert.equal(returned.utilidad_neta,0);assert.equal(returned.cantidad_neta,0);
 const recent=await f.request('/api/sales/today?sucursal_id='+ids.sucursalA,{token:f.tokenA});assert.equal(recent.status,200);
 const row=recent.data.rows.find(r=>r.id===s.id);assert.equal(Number(row.total),12);assert.equal(Number(row.total_original),26.9);assert.equal(Number(row.total_devuelto),14.9);
 const printable=await f.request('/api/sales/'+s.id+'/receipt?view=print',{token:f.tokenA});assert.equal(Number(printable.data.venta.total),26.9);
 assert.ok([403,404].includes((await f.request('/api/sales/'+s.id+'/receipt?view=detail',{token:f.tokenB})).status));
 const discounted=await sale(9,[[2,5,1,9]]);
 await refund(discounted,discounted.details[0],1,4.5);
 let d=(await f.request('/api/sales/'+discounted.id+'/receipt?view=detail',{token:f.tokenA})).data;
 assert.equal(d.venta.total_neto,4.5);assert.equal(d.items[0].total_neto,4.5);assert.equal(d.items[0].utilidad_neta,3.5);
 await refund(discounted,discounted.details[0],1,4.5);await f.query("update ventas set estado='ANULADA' where id=$1",[discounted.id]);
 d=(await f.request('/api/sales/'+discounted.id+'/receipt?view=detail',{token:f.tokenA})).data;
 assert.equal(d.venta.total_neto,0);assert.equal(d.venta.total_devuelto,9);assert.equal(d.items[0].utilidad_neta,0);
 const normal=await sale(10,[[2,5,1,10]]);
 d=(await f.request('/api/sales/'+normal.id+'/receipt?view=detail',{token:f.tokenA})).data;
 assert.equal(d.venta.total_neto,10);assert.equal(d.venta.total_devuelto,0);assert.equal(d.items[0].utilidad_neta,8);

 const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
 const summary=html.slice(html.indexOf('function saleNetSummary(v)'),html.indexOf('function recentSaleKey(x)'));
 const rendered=vm.runInNewContext(summary+';saleNetSummary(v)',{v:detail.data.venta,money:n=>'S/ '+Number(n).toFixed(2)});
 assert.match(rendered,/Venta original: S\/ 26\.90/);assert.match(rendered,/Devuelto: S\/ 14\.90/);assert.match(rendered,/TOTAL NETO: S\/ 12\.00/);
 const nodes=new Map();const $=id=>{if(!nodes.has(id))nodes.set(id,{textContent:'',innerHTML:'',setAttribute(){},classList:{add(){},remove(){}}});return nodes.get(id)};
 const fn=html.slice(html.indexOf('async function openRecentSaleDetail(id)'),html.indexOf("if($('recentSalesRefresh'))"));
 const end=fn.indexOf("if($('recentSaleRows'))");
 const context={$,recentSalesData:{rows:[{id:s.id,total:12}]},recentSaleKey:x=>x.id,recentSaleDetailVersion:0,recentSaleDetailPending:new Map(),state:{branchId:ids.sucursalA,token:f.tokenA},api:async()=>detail.data,money:n=>'S/ '+Number(n).toFixed(2),esc:String,closeRecentSaleDetail(){},showReceipt(){},openReturnSale(){},showAppNotice(){}};
 vm.createContext(context);vm.runInContext(summary+fn.slice(0,end<0?undefined:end),context);await vm.runInContext('openRecentSaleDetail('+JSON.stringify(s.id)+')',context);
 assert.match($('saleDetailBody').innerHTML,/TOTAL NETO: S\/ 12\.00/);
 assert.match($('saleDetailBody').innerHTML,/<b>S\/ 0\.00<\/b>/);
});

