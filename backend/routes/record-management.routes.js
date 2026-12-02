'use strict';
const express=require('express');
const controller=require('../controllers/record-management.controller');
const router=express.Router();
router.get('/record-management',controller.list);
router.get('/record-management/history',controller.history);
router.post('/record-management/:type/:id/void',controller.void);
module.exports=router;
