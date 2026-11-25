import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../public/sales-chart.js',import.meta.url),'utf8');
function fixture(){
 const element=()=>({children:[],style:{},attrs:{},className:'',classList:{add(){}},append(...nodes){this.children.push(...nodes)},replaceChildren(){this.children=[]},setAttribute(k,v){this.attrs[k]=v},focus(){this.onfocus?.()}});
 const c={Intl,document:{createElement:element},globalThis:{}};vm.runInNewContext(source,c);
 const box=element();box.id='chart';return {box,render:rows=>c.globalThis.renderWebSalesCurve(box,rows)};
}
test('15 días y 12 meses: colores variados, valores visibles y detalle por teclado',()=>{
 for(const length of [15,12]){
  const f=fixture(),rows=Array.from({length},(_,i)=>({month:i+1,label:'Periodo '+i,total:(i+1)*100}));f.render(rows);
  const plot=f.box.children.find(n=>n.className==='curve-plot'),bars=plot.children.filter(n=>n.className==='sales-combo-bar'),amounts=plot.children.filter(n=>n.className==='sales-bar-amount'),dots=plot.children.filter(n=>n.className==='curve-dot');
  assert.equal(bars.length,length);assert.equal(amounts.length,length);assert.ok(new Set(bars.map(b=>b.style.backgroundColor)).size>=10);
  const tip=f.box.children.find(n=>n.className==='curve-tip');dots[0].onfocus();assert.equal(tip.hidden,false);assert.match(tip.textContent,/Periodo 0/);dots[0].onkeydown({key:'ArrowRight',preventDefault(){}});assert.match(tip.textContent,/Periodo 1/);
  assert.ok(amounts.every(n=>n.textContent.endsWith('.00')));
 }
});
test('Ceros y negativos conservan signo y barras dentro del gráfico',()=>{
 const f=fixture();f.render([{total:-20,label:'Negativo'},{total:0,label:'Cero'},{total:40,label:'Positivo'}]);
 const plot=f.box.children.find(n=>n.className==='curve-plot'),bars=plot.children.filter(n=>n.className==='sales-combo-bar'),amounts=plot.children.filter(n=>n.className==='sales-bar-amount');
 assert.equal(parseFloat(bars[1].style.height),0);assert.match(amounts[0].textContent,/-20/);
 for(const bar of bars)assert.ok(parseFloat(bar.style.top)>=0&&parseFloat(bar.style.height)>=0&&parseFloat(bar.style.top)+parseFloat(bar.style.height)<=100);
});
