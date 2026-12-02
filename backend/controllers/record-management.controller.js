'use strict';
const service=require('../services/record-management.service');
function respond(res,data,status=200){return res.status(status).json({success:true,data});}
module.exports={
  list(req,res,next){try{return respond(res,service.listRecords(req.app.locals.db,req.query));}catch(e){return next(e);}},
  history(req,res,next){try{return respond(res,service.listVoidHistory(req.app.locals.db,req.query));}catch(e){return next(e);}},
  void(req,res,next){try{return respond(res,service.voidRecord(req.app.locals.db,req.params.type,req.params.id,req.body||{}));}catch(e){return next(e);}}
};
