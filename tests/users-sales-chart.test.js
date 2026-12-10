import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
const source=fs.readFileSync(new URL('../public/users-sales-chart.js',import.meta.url),'utf8');
function harness(){
 const nodes=new Map();
 function node(){const n={value:'',hidden:false,innerHTML:'',textContent:'',firstChild:{textContent:''},selectedOptions:[{textContent:'Principal'}],events:{},setAttribute(){},addEventListener(name,fn){this.events[name]=fn;},prepend(){},before(){},replaceChildren(){this.innerHTML='';}};n.parentElement=n;return n;}
 const get=id=>{if(!nodes.has(id))nodes.set(id,node());return nodes.get(id);};
 const chartNodes=[];
 const context={Intl,Date,Number,JSON,URLSearchParams,console,document:{getElementById:get,querySelector:()=>node(),createElement:()=>{const n=node();chartNodes.push(n);return n;}},reportCenterType:'users',reportCenterData:null,state:{reportGlobal:false},reportBranchOptions(){},rcSetKpis(){},rcSetHead(cols){context.headers=cols;},rcSetRows(rows,cols){context.table=rows.map(r=>cols.map(c=>c(r)));},rcNum:v=>String(v??0),rcMoney:v=>String(v??0),updateReportCenterUi(){},renderReportCenter(){},loadReportCenter(){context.delegated=true;},exportReportCenter(){context.exported=true;},exportReportCenterPdf(){context.exported=true;},api:async()=>({summary:{ventas:100},rows:[{usuario:'Mariluz',ventas:100,tickets:2}]})};
 context.window=context;vm.createContext(context);vm.runInContext(source,context);
 get('repFrom').value='2026-11-01';get('repTo').value='2026-11-30';get('repBranch').value='branch-allowed';
 return {context,get,box:chartNodes[1]};
}
test('participation handles zero, negative and invalid amounts without misleading sectors',()=>{
 const {context:c}=harness(),f=c.EDUXFACUsersChart.model;
 assert(Math.abs(f([{ventas:225},{ventas:210},{ventas:160}]).rows.reduce((s,r)=>s+r.percent,0)-100)<1e-9);
 const adjusted=f([{ventas:100},{ventas:-20}]);assert.equal(adjusted.total,80);assert.equal(adjusted.rows[0].percent,100);assert.equal(adjusted.rows[1].percent,0);assert.equal(adjusted.negative,true);
 assert.equal(f([{ventas:0}]).positive,0);assert.throws(()=>f([{ventas:'invalid'}]));
});
test('month selection respects leap years and updates the actual requested date range',async()=>{
 const {context:c,get}=harness();get('usersSalesMonth').value='2';get('usersSalesYear').value='2024';get('usersSalesMonth').events.change();assert.equal(get('repTo').value,'2024-02-29');
 let requested;c.api=async url=>{requested=url;return {summary:{},rows:[]};};await c.loadReportCenter();assert(requested.includes('hasta=2024-02-29'));assert(requested.includes('sucursal_id=branch-allowed'));assert.equal(c.EDUXFACUsersChart.monthRange(2025,2)[1],'2025-02-28');
});
test('chart escapes seller names and does not add redacted financial columns',async()=>{
 const {context:c,box}=harness();c.api=async()=>({summary:{ventas:100},rows:[{usuario:'<img src=x onerror=alert(1)>',ventas:100,tickets:1}]});await c.loadReportCenter();assert(!box.innerHTML.includes('<img'));assert(box.innerHTML.includes('&lt;img'));assert(!c.headers.includes('Costo'));assert(!c.headers.includes('Utilidad'));assert(c.headers.includes('Participación'));
});
test('filter edits discard pending responses and prevent exporting stale results',async()=>{
 const {context:c,get,box}=harness();let resolve;c.api=()=>new Promise(r=>resolve=r);const pending=c.loadReportCenter();get('repFrom').value='2026-10-01';get('repFrom').events.input();resolve({summary:{},rows:[{usuario:'Old',ventas:100}]});await pending;assert.equal(c.reportCenterData,null);assert.equal(box.hidden,true);await c.exportReportCenter();assert(!c.exported);assert(get('repExportStatus').textContent.includes('Buscar'));
});
test('latest concurrent search wins and other reports retain their loader',async()=>{
 const {context:c}=harness(),resolvers=[];c.api=()=>new Promise(r=>resolvers.push(r));const first=c.loadReportCenter(),second=c.loadReportCenter();resolvers[1]({summary:{},rows:[{usuario:'New',ventas:2}]});await second;resolvers[0]({summary:{},rows:[{usuario:'Old',ventas:1}]});await first;assert.equal(c.reportCenterData.rows[0].usuario,'New');c.reportCenterType='sales';await c.loadReportCenter();assert(c.delegated);
});
