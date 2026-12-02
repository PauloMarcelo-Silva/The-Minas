const inventory = require('../services/inventory.service');
function send(res, data, status=200){return res.status(status).json({success:true,data});}
module.exports={
  list(req,res,next){try{return send(res,inventory.listInventory(req.app.locals.db,req.query));}catch(e){return next(e);}},
  summary(req,res,next){try{return send(res,inventory.inventorySummary(req.app.locals.db));}catch(e){return next(e);}},
  weights(req,res,next){try{return send(res,inventory.listWeights(req.app.locals.db,req.query));}catch(e){return next(e);}},
  movements(req,res,next){try{return send(res,inventory.listMovements(req.app.locals.db,req.query));}catch(e){return next(e);}},
  convert(req,res,next){try{return send(res,inventory.convertPiecesToKg(req.app.locals.db,req.body||{}),201);}catch(e){return next(e);}},
  adjust(req,res,next){try{return send(res,inventory.createAdjustment(req.app.locals.db,req.body||{}),201);}catch(e){return next(e);}}
};
