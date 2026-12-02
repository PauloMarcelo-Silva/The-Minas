'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {openDatabase}=require('../backend/database');
const {createApp}=require('../backend/app');
const catalog=require('../backend/services/catalog.service');

async function withServer(t){
  const {db}=openDatabase({filename:':memory:'});
  const app=createApp({db});
  const server=app.listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  const base=`http://127.0.0.1:${server.address().port}`;
  t.after(async()=>{await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));db.close();});
  return {db,base};
}
async function request(base,path,options={}){
  const response=await fetch(`${base}${path}`,{...options,headers:{'Content-Type':'application/json',...(options.headers||{})}});
  const body=await response.json();
  return {status:response.status,body};
}

test('API Etapa 9.3: registra venda avulsa, lista no faturamento e permite completar custo depois',async t=>{
  const {db,base}=await withServer(t);
  const customer=catalog.createCustomer(db,{name:'Cliente venda histórica API'});
  const product=db.prepare("SELECT * FROM products WHERE code='DIVERSOS-AVULSO'").get();
  const created=await request(base,'/api/sales/manual',{method:'POST',body:JSON.stringify({
    customer_id:customer.id,sold_at:'2026-10-12',items:[{product_id:product.id,unit:'kg',quantity:'2.500',unit_price:'62.20',description:'Diversos Vereda'}]
  })});
  assert.equal(created.status,201);
  assert.equal(created.body.data.origin,'manual_sale');
  assert.equal(created.body.data.total_cents,15550);
  assert.equal(created.body.data.costs_incomplete,true);
  const list=await request(base,'/api/sales');
  assert.equal(list.status,200);
  assert.equal(list.body.data.length,1);
  assert.equal(list.body.data[0].origin,'manual_sale');
  const item=created.body.data.items[0];
  const updated=await request(base,`/api/sales/${created.body.data.id}/items/${item.id}/cost`,{method:'PATCH',body:JSON.stringify({unit_cost:'44.00'})});
  assert.equal(updated.status,200);
  assert.equal(updated.body.data.costs_incomplete,false);
  assert.equal(updated.body.data.cost_cents,11000);
  const deliveries=await request(base,'/api/deliveries');
  assert.equal(deliveries.status,200);
  assert.equal(deliveries.body.data.length,0,'venda avulsa não deve aparecer como entrega operacional');
});
