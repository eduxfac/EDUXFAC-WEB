import {createHash} from 'node:crypto';

// Seller's item code: UBL an..30. Keep the catalogue identifier unchanged;
// only adapt the copy sent to the electronic billing service.
export function cpeItemCode(value){
 const code=String(value??'').replace(/^ +| +$/g,'');
 if(code&&Array.from(code).length<=30&&!/[^\S ]|[\u0000-\u001f\u007f]/u.test(code))return code;
 const manual=/^ITEM-([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/i.exec(code);
 if(manual)return 'ITEM-'+Buffer.from(manual[1].replaceAll('-',''),'hex').toString('base64url');
 return 'SKU-'+createHash('sha256').update(code).digest('hex').slice(0,26);
}
