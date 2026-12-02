const test=require('node:test');
const assert=require('node:assert/strict');
const {openDatabase}=require('../backend/database');
const catalog=require('../backend/services/catalog.service');
const orders=require('../backend/services/orders.service');
const documents=require('../backend/services/order-document.service');

test('Etapa 6: pedido do cliente inclui texto com peso, peças e gera PDF A4',()=>{
  const {db}=openDatabase({filename:':memory:'});
  try{
    const customer=catalog.createCustomer(db,{name:'Cliente São João'});
    const product=catalog.createProduct(db,{name:'Queijo Canastra',sale_mode:'both',sale_unit:'kg',default_weight_kg:'0.500',sale_price_kg:'50.00',sale_price_piece:'25.00'});
    const order=orders.createOrder(db,{customerId:customer.id,ordered_at:'2026-11-22',items:[{productId:product.id,unit:'kg',weight_kg:'2.000'}]});
    const doc=documents.buildOrderDocument(db,order.id);
    assert.match(doc.text,/Cliente São João/);
    assert.match(doc.filename_base,/^2026-11-22_Cliente-Sao-Joao_PED-202611-\d{4}$/);
    assert.match(doc.text,/2,000 kg/);
    assert.match(doc.text,/~4 peças/);
    assert.match(doc.text,/R\$\s*100,00/);
    const pdf=documents.generatePdf(doc);
    assert.ok(Buffer.isBuffer(pdf));
    assert.ok(pdf.length>650);
    assert.equal(pdf.subarray(0,8).toString('ascii'),'%PDF-1.4');
    assert.match(pdf.toString('latin1'),/Queijo Canastra/);
    assert.match(pdf.toString('latin1'),/Cliente São João/);
    assert.match(pdf.toString('ascii'),/startxref/);
  }finally{db.close();}
});
