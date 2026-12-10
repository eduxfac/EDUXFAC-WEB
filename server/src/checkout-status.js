// Read-only recovery: never create a sale or issue a fiscal document while checking.
export function registerCheckoutStatus(app,{auth,tx,branchAccess}) {
 const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
 app.get('/api/sales/checkout/:command/status',auth,async(req,res)=>{
  res.setHeader('Cache-Control','no-store');
  try {
   const command=String(req.params.command).toLowerCase(),branch=req.query.sucursal_id;
   if(!uuid.test(command)||!uuid.test(String(branch)))return res.status(400).json({error:'Intento o sucursal inválidos.'});
   const result=await tx(async db=>{
    await branchAccess(db,req.user,branch);
    // Serialize with checkout, including a sale whose COMMIT is still in progress.
    await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[req.user.empresa_id+':checkout:'+command]);
    const sale=(await db.query(`SELECT v.* FROM venta_checkout_comandos cc
      JOIN ventas v ON v.id=cc.venta_id AND v.empresa_id=cc.empresa_id
      WHERE cc.empresa_id=$1 AND cc.command_id=$2 AND cc.sucursal_id=$3 AND v.sucursal_id=$3 AND v.usuario_id=$4`,
      [req.user.empresa_id,command,branch,req.user.sub])).rows[0];
    // Absence is not permission to discard the durable intent: another request may follow.
    return sale?{state:'CONFIRMED',sale}:{state:'UNCONFIRMED'};
   });
   res.json(result);
  }catch(e){res.status(e.status||503).json({error:e.status?e.message:'No se pudo verificar la venta. Se conserva el intento original.'});}
 });
}
