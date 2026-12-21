import {isRealCountLot,validateCount} from './inventory-count.js';

// Dated lots come first; missing expiry never stands for an invented date.
function byExpiry(lots,latest=false){
 return [...lots].sort((a,b)=>{
  const left=a.fecha_vencimiento,right=b.fecha_vencimiento;
  if(!left||!right)return left?-1:right?1:String(a.id).localeCompare(String(b.id));
  const order=String(left).localeCompare(String(right));
  return (latest?-order:order)||String(a.id).localeCompare(String(b.id));
 });
}

export async function manualStockPlan(db,productId,branchId,inv,target,baseline){
 const diff=validateCount(inv.lots,inv.total,target,baseline);
 if(!diff)return {diff,allocations:[]};
 const real=inv.lots.filter(isRealCountLot);
 if(diff>0){
  const lot=byExpiry(real,true)[0]||inv.lots.find(l=>l.numero_lote===null)||null;
  return {diff,allocations:[{lot,quantity:diff}]};
 }
 const positive=l=>Math.round(Number(l.cantidad_disponible)*1000)>0;
 const ordered=[...byExpiry(real.filter(positive)),
  ...byExpiry(inv.lots.filter(l=>!isRealCountLot(l)&&positive(l)))];
 let remaining=-Math.round(diff*1000);
 const allocations=[];
 for(const lot of ordered){
  if(!remaining)break;
  const take=Math.min(remaining,Math.round(Number(lot.cantidad_disponible)*1000));
  allocations.push({lot,quantity:-take/1000});remaining-=take;
 }
 if(remaining)throw new Error('Stock insuficiente para completar el ajuste sin saldos negativos.');
 return {diff,allocations};
}
