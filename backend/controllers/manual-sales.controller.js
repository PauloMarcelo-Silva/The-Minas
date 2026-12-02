'use strict';
const manual=require('../services/manual-sales.service');
const deliveries=require('../services/deliveries.service');
function respond(res,data,status=200){return res.status(status).json({success:true,data});}
module.exports={
  create(req,res,next){
    try{
      const created=manual.createManualSale(req.app.locals.db,req.body||{});
      return respond(res,deliveries.getSale(req.app.locals.db,created.id),201);
    }catch(error){return next(error);}
  },
  updateCost(req,res,next){
    try{
      manual.updateManualSaleItemCost(req.app.locals.db,req.params.id,req.params.itemId,req.body||{});
      return respond(res,deliveries.getSale(req.app.locals.db,req.params.id));
    }catch(error){return next(error);}
  }
};
