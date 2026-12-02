'use strict';
const service=require('../services/deliveries.service');
function respond(res,data,status=200){return res.status(status).json({success:true,data});}
module.exports={
  eligible(req,res,next){try{return respond(res,service.listEligibleOrders(req.app.locals.db));}catch(e){return next(e);}},
  remaining(req,res,next){try{return respond(res,service.orderItemsWithRemaining(req.app.locals.db,req.params.id));}catch(e){return next(e);}},
  list(req,res,next){try{return respond(res,service.listDeliveries(req.app.locals.db,req.query));}catch(e){return next(e);}},
  get(req,res,next){try{return respond(res,service.getDelivery(req.app.locals.db,req.params.id));}catch(e){return next(e);}},
  create(req,res,next){try{return respond(res,service.createDelivery(req.app.locals.db,req.body||{}),201);}catch(e){return next(e);}},
  confirm(req,res,next){try{return respond(res,service.confirmDelivery(req.app.locals.db,req.params.id,req.body||{}));}catch(e){return next(e);}},
  cancel(req,res,next){try{return respond(res,service.cancelDelivery(req.app.locals.db,req.params.id));}catch(e){return next(e);}},
  sales(req,res,next){try{return respond(res,service.listSales(req.app.locals.db,req.query));}catch(e){return next(e);}},
  sale(req,res,next){try{return respond(res,service.getSale(req.app.locals.db,req.params.id));}catch(e){return next(e);}}
};
