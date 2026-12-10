import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../public/sunat.js',import.meta.url),'utf8');
function setup(fetch){const buttons=['FACTURA','BOLETA','NOTA DE CREDITO','ORDEN'].map(s=>({dataset:{saleDoc:s},disabled:false}));const nodes=Object.fromEntries(['cpeReceipt','cpeReceiptA4','cpeReceiptStatus'].map(k=>[k,{}]));nodes.saleDocumentSelect={options:['FACTURA','BOLETA','NOTA DE CREDITO','ORDEN','COTIZACION'].map(value=>({value,disabled:false}))};const context={window:{},document:{querySelectorAll:()=>buttons,getElementById:id=>nodes[id],createElement:()=>({click(){}})},localStorage:{getItem:()=>''},fetch,URL:{createObjectURL:()=>'',revokeObjectURL(){}},setTimeout(){}};vm.runInNewContext(source,context);return {api:context.window.eduxfacSunat,buttons,nodes};}
const response=cfg=>({ok:true,json:async()=>cfg});
test('POS respeta comprobantes de la sucursal y descarta respuestas anteriores',async()=>{let first;const {api,buttons}=setup(path=>path.endsWith('a')?new Promise(r=>first=r):Promise.resolve(response({habilitado:true,comprobantes_habilitados:['03']})));const pending=api.updatePos('a');await api.updatePos('b');first(response({habilitado:true,comprobantes_habilitados:['01']}));await pending;assert.deepEqual(buttons.map(b=>b.disabled),[true,false,true,false]);});
test('POS bloquea emisión si no puede verificar configuración',async()=>{const {api,buttons}=setup(async()=>{throw Error('offline');});await api.updatePos('a');assert.deepEqual(buttons.map(b=>b.disabled),[true,true,true,false]);});

test('selector visible bloquea boleta/factura sin habilitación, conserva orden y cotización',async()=>{const {api,nodes}=setup(async()=>response({habilitado:false}));await api.updatePos('a');assert.deepEqual(nodes.saleDocumentSelect.options.map(o=>o.disabled),[true,true,true,false,false]);});
test('selector visible respeta comprobantes permitidos y falla cerrado al perder conexión',async()=>{let offline=false;const {api,nodes}=setup(async()=>{if(offline)throw Error('offline');return response({habilitado:true,comprobantes_habilitados:['03']});});await api.updatePos('a');assert.deepEqual(nodes.saleDocumentSelect.options.map(o=>o.disabled),[true,false,true,false,false]);offline=true;await api.updatePos('a');assert.deepEqual(nodes.saleDocumentSelect.options.map(o=>o.disabled),[true,true,true,false,false]);});
test('Recibo ofrece ticket 80 mm y A4 con descargas independientes',async()=>{const paths=[];const {api,nodes}=setup(async path=>{paths.push(path);return {ok:true,blob:async()=>({}),headers:{get:()=>null}};});api.receipt({documento_id:'doc',estado:'FIRMADO'});assert.equal(nodes.cpeReceipt.textContent,'Ticket SUNAT 80 mm');await nodes.cpeReceipt.onclick();await nodes.cpeReceiptA4.onclick();assert.deepEqual(paths,['/api/sunat/documents/doc/files/ticket','/api/sunat/documents/doc/files/pdf']);api.receipt(null);assert.equal(nodes.cpeReceipt.hidden,true);assert.equal(nodes.cpeReceiptA4.hidden,true);});

test('Impresión directa obtiene QR del documento firmado sin enviar a SUNAT',async()=>{
 const paths=[],data={id:'doc',serie:'BL05',number:5,state:'FIRMADO',xml_hash:'hash',qr_image:'data:image/svg+xml;base64,PHN2Zy8+'};
 const {api}=setup(async(path,options)=>{paths.push([path,options.method]);return response(path.endsWith('/sign')?{id:'doc',state:'FIRMADO'}:data);});
 const job={id:'job',documento_id:null,estado:'PENDIENTE'};
 assert.equal(await api.printData(job),data);
 assert.deepEqual(paths,[['/api/sunat/outbox/job/sign','POST'],['/api/sunat/documents/doc/print-data','GET']]);
 assert.equal(job.documento_id,'doc');assert.equal(job.estado,'FIRMADO');
});
test('Reimpresión conserva documento aceptado y rechaza QR ausente o de otro documento',async()=>{
 const paths=[];let data={id:'doc',xml_hash:'hash',qr_image:'data:image/svg+xml;base64,PHN2Zy8+'};
 const {api}=setup(async path=>{paths.push(path);return response(data);});
 const job={documento_id:'doc',estado:'ACEPTADO'};await api.printData(job);
 assert.deepEqual(paths,['/api/sunat/documents/doc/print-data']);
 data={...data,id:'other'};await assert.rejects(api.printData(job),/QR SUNAT/);
 data={...data,id:'doc',qr_image:''};await assert.rejects(api.printData(job),/QR SUNAT/);
 assert.equal(await api.printData(null),null);
});
