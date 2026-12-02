(() => {
  'use strict';
  const main=document.getElementById('mainContent');
  const esc=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const money=c=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(Number(c||0)/100);
  const dateNow=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
  const weight=grams=>(grams/1000).toLocaleString('pt-BR',{minimumFractionDigits:3,maximumFractionDigits:3})+' kg';
  const qty=(value,unit)=>unit==='kg'?weight(value):`${value} ${value===1?'peça':'peças'}`;
  const statusMap={draft:'Rascunho',preparing:'Em separação',confirmed:'Confirmada',cancelled:'Cancelada'};
  async function api(url,options={}){
    const response=await fetch(url,{...options,headers:{Accept:'application/json',...(options.body?{'Content-Type':'application/json'}:{}),...(options.headers||{})}});
    let envelope;try{envelope=await response.json();}catch{throw new Error('Resposta inválida do servidor.');}
    if(!response.ok||!envelope.success)throw new Error(envelope.error?.message||`Falha (${response.status}).`);
    return envelope.data;
  }
  function toast(message,kind='success'){
    let el=document.getElementById('deliveriesToast');
    if(!el){el=document.createElement('div');el.id='deliveriesToast';el.className='catalog-toast';document.body.appendChild(el);}
    el.textContent=message;el.dataset.type=kind;el.classList.add('visible');clearTimeout(toast.timer);toast.timer=setTimeout(()=>el.classList.remove('visible'),4500);
  }
  function modal(title,body,onSubmit,action='Salvar'){
    document.getElementById('deliveriesDialog')?.remove();
    const dialog=document.createElement('dialog');dialog.className='catalog-dialog';dialog.id='deliveriesDialog';
    dialog.innerHTML=`<form class="dialog-form"><div class="dialog-heading"><div><div class="eyebrow">DE MINAS ERP · VENDAS E ENTREGAS</div><h2>${esc(title)}</h2></div><button type="button" class="icon-btn" data-close>×</button></div><div class="dialog-body">${body}</div><div class="dialog-actions"><button type="button" class="secondary-btn" data-close>Fechar</button><button type="submit" class="primary-btn">${esc(action)}</button></div></form>`;
    document.body.appendChild(dialog);
    dialog.querySelectorAll('[data-close]').forEach(button=>button.addEventListener('click',()=>dialog.close()));
    dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close();});
    dialog.querySelector('form').addEventListener('submit',async e=>{
      e.preventDefault();const form=e.currentTarget;if(!form.reportValidity())return;
      const button=form.querySelector('[type="submit"]');button.disabled=true;button.textContent='Processando...';
      try{await onSubmit(new FormData(form),form);dialog.close();}
      catch(error){toast(error.message,'error');button.disabled=false;button.textContent=action;}
    });dialog.showModal();return dialog;
  }
  function renderDeliveryItem(item){
    const isKg=item.unit==='kg';
    const max=isKg?(item.remaining_quantity/1000).toFixed(3):String(item.remaining_quantity);
    const value=item.quoted_unit_price_cents===null?'':(item.quoted_unit_price_cents/100).toFixed(2);
    return `<div class="order-item-editor" data-delivery-item data-id="${item.id}" data-unit="${item.unit}">
      <div class="order-item-top"><strong>${esc(item.product_name)}</strong><small>${esc(qty(item.remaining_quantity,item.unit))} pendente(s)</small></div>
      <div class="form-grid">
        <label class="form-field"><span>Entregar agora (${isKg?'kg':'peças'})</span><input name="quantity" type="number" min="0" max="${max}" step="${isKg?'0.001':'1'}" value="${max}" required></label>
        <label class="form-field"><span>Preço real por ${isKg?'kg':'peça'} (R$)</span><input name="unit_price" type="number" min="0" step="0.01" value="${esc(value)}" placeholder="Obrigatório se entregar" /></label>
        <label class="form-field"><span>Desconto deste item (R$)</span><input name="discount" type="number" min="0" step="0.01" value="0.00" /></label>
      </div>
      <p class="field-hint">Deixe quantidade 0 para não incluir este produto nesta entrega. Pode entregar apenas parte do pedido.</p>
    </div>`;
  }
  async function newDelivery(){
    const options=await api('/api/deliveries/eligible-orders');
    if(!options.length){toast('Não existem pedidos confirmados disponíveis para nova entrega.','error');return;}
    const body=`<div class="form-grid"><label class="form-field full"><span>Pedido confirmado *</span><select name="order_id" required id="deliveryOrderSelect"><option value="">Selecione um pedido</option>${options.map(item=>`<option value="${item.id}" data-expected="${esc(item.expected_delivery_date||item.ordered_at||'')}">${esc(item.order_number)} · ${esc(item.customer_name)} · previsão ${esc(item.expected_delivery_date||item.ordered_at||'—')}</option>`).join('')}</select></label>
      <label class="form-field"><span>Data prevista da entrega</span><input name="scheduled_at" type="date" value="${dateNow()}"></label>
      <label class="form-field full"><span>Observações</span><textarea name="notes" maxlength="2000" rows="2" placeholder="Ex.: Entregar pela manhã"></textarea></label></div>
      <div class="order-items-heading"><div><strong>Itens a separar</strong><p>As quantidades informadas são o que será efetivamente entregue, podendo ser parciais.</p></div></div>
      <div id="deliveryItemRows"><p class="form-hint">Selecione o pedido para visualizar os produtos pendentes.</p></div>
      <p class="form-hint">Salvar cria apenas um rascunho de entrega. O estoque só será baixado e a venda faturada depois de clicar em <strong>Confirmar entrega</strong>.</p>`;
    const dialog=modal('Nova entrega',body,async data=>{
      const items=[...dialog.querySelectorAll('[data-delivery-item]')].map(row=>({
        orderItemId:Number(row.dataset.id),unit:row.dataset.unit,
        quantity:row.querySelector('[name="quantity"]').value,
        unit_price:row.querySelector('[name="unit_price"]').value,
        discount:row.querySelector('[name="discount"]').value
      })).filter(item=>Number(item.quantity)>0).map(({unit,...rest})=>rest);
      if(!items.length)throw new Error('Informe pelo menos um produto com quantidade maior que zero.');
      if(items.some(item=>!item.unit_price))throw new Error('Informe o preço de venda de todos os produtos incluídos.');
      const created=await api('/api/deliveries',{method:'POST',body:JSON.stringify({orderId:Number(data.get('order_id')),scheduled_at:data.get('scheduled_at'),notes:data.get('notes'),items})});
      toast(`Entrega ${created.delivery_number} criada como rascunho.`);
      await render('deliveries');
    },'Salvar separação');
    const orderSelect=dialog.querySelector('#deliveryOrderSelect');
    const container=dialog.querySelector('#deliveryItemRows');
    orderSelect.addEventListener('change',async()=>{
      if(!orderSelect.value){container.innerHTML='';return;}
      const selectedOption=orderSelect.selectedOptions[0];
      const expected=selectedOption?.dataset.expected;
      if(expected)dialog.querySelector('[name="scheduled_at"]').value=expected;
      container.innerHTML='<p class="form-hint">Carregando produtos...</p>';
      try{
        const order=await api(`/api/deliveries/orders/${orderSelect.value}/remaining`);
        container.innerHTML=order.items.filter(item=>item.remaining_quantity>0).map(renderDeliveryItem).join('')||'<p>Pedido sem saldo pendente.</p>';
      }catch(err){container.innerHTML='';toast(err.message,'error');}
    });
  }
  function detailHtml(delivery){
    const rows=delivery.items.map(item=>`<tr><td>${esc(item.product_name)}</td><td>${qty(item.unit==='kg'?item.weight_grams:item.quantity_pieces,item.unit)}</td><td>${money(item.unit_price_cents)} / ${item.unit==='kg'?'kg':'peça'}</td><td>${money(item.discount_cents)}</td><td>${money(item.gross_cents-item.discount_cents)}</td></tr>`).join('');
    return `<div class="supplier-detail-strip"><div><span class="supplier-detail-label">Pedido</span><strong>${esc(delivery.order_number)}</strong></div><div><span class="supplier-detail-label">Cliente</span><strong>${esc(delivery.customer_name)}</strong></div><div><span class="supplier-detail-label">Situação</span><strong>${esc(statusMap[delivery.status]||delivery.status)}</strong></div></div>
      <div class="table-wrap"><table class="data-table"><thead><tr><th>Produto</th><th>Quantidade</th><th>Preço</th><th>Desconto</th><th>Total</th></tr></thead><tbody>${rows}</tbody></table></div>
      <div class="order-total-line"><span>Total da entrega</span><strong>${money(delivery.total_cents)}</strong></div>
      ${delivery.sale?`<p class="form-hint">Venda ${esc(delivery.sale.sale_number)} gerada. Conta a receber #${delivery.sale.receivable_id} registrada.</p>`:'<p class="form-hint">Rascunho: ainda não gerou venda, contas a receber ou baixa de estoque.</p>'}
      ${delivery.notes?`<p class="form-hint">Observações: ${esc(delivery.notes)}</p>`:''}`;
  }
  async function showDelivery(id){
    const result=await api(`/api/deliveries/${id}`);
    const dialog=modal(`Entrega ${result.delivery_number}`,detailHtml(result),()=>{},'Fechar');
    const btn=dialog.querySelector('[type="submit"]');btn.type='button';btn.addEventListener('click',()=>dialog.close());
  }
  async function confirmDelivery(id){
    const result=await api(`/api/deliveries/${id}`);
    if(!confirm(`Confirmar entrega ${result.delivery_number}? Esta operação BAIXA o estoque e cria uma venda e uma conta a receber. Não pode ser desfeita diretamente nesta etapa.`))return;
    const deliveredAt=prompt('Informe a data da entrega (AAAA-MM-DD):',dateNow());
    if(deliveredAt===null)return;
    const done=await api(`/api/deliveries/${id}/confirm`,{method:'PATCH',body:JSON.stringify({delivered_at:deliveredAt})});
    toast(`Entrega confirmada. Venda ${done.sale.sale_number} gerada.`);
    await render('deliveries');
  }
  async function cancelDelivery(id){
    if(!confirm('Cancelar somente este rascunho de entrega? O pedido do cliente permanecerá disponível.'))return;
    await api(`/api/deliveries/${id}/cancel`,{method:'PATCH',body:'{}'});
    toast('Rascunho de entrega cancelado.');await render('deliveries');
  }
  async function newManualSale(){
    const [customers,products]=await Promise.all([
      api('/api/customers?status=active'),
      api('/api/products?status=active')
    ]);
    const stockless=products.filter(product=>Number(product.tracks_inventory)===0);
    if(!customers.length)throw new Error('Cadastre ou reative um cliente antes de registrar a venda avulsa.');
    if(!stockless.length)throw new Error('Não existe produto sem controle de estoque. Confira o cadastro Diversos.');
    const productOptions=stockless.map(product=>`<option value="${product.id}" data-price-piece="${product.sale_price_piece_cents??''}" data-price-kg="${product.sale_price_kg_cents??''}" data-sale-unit="${esc(product.sale_unit||'kg')}">${esc(product.name)}${product.code?` · ${esc(product.code)}`:''}</option>`).join('');
    const customerOptions=customers.map(customer=>`<option value="${customer.id}">${esc(customer.name)}</option>`).join('');
    const body=`<div class="record-management-notice"><strong>Venda avulsa/histórica</strong><p>Registra faturamento e conta a receber sem criar compra, entrada ou saída de estoque. Use para vendas antigas anotadas como Diversos.</p></div>
      <div class="form-grid">
        <label class="form-field full"><span>Cliente *</span><select name="customer_id" required><option value="">Selecione um cliente</option>${customerOptions}</select></label>
        <label class="form-field"><span>Data da venda *</span><input name="sold_at" type="date" value="${dateNow()}" required></label>
        <label class="form-field"><span>Vencimento (opcional)</span><input name="due_date" type="date"></label>
        <label class="form-field full"><span>Observações</span><textarea name="notes" rows="2" maxlength="2000" placeholder="Ex.: vendas históricas de outubro anotadas como diversos"></textarea></label>
      </div>
      <div class="order-items-heading"><div><strong>Itens vendidos</strong><p>Informe preço de venda e, se souber, o custo unitário de aquisição para calcular o lucro.</p></div><button type="button" class="secondary-btn" id="addManualSaleItem">＋ Adicionar item</button></div>
      <div id="manualSaleItemRows"></div>
      <p class="form-hint">O preço padrão inicial de Diversos é R$ 62,20/kg, editável em cada venda. Se o custo ficar em branco, o faturamento será registrado, mas o lucro ficará pendente até você informar o custo.</p>`;
    const dialog=modal('Registrar venda avulsa/histórica',body,async data=>{
      const items=[...dialog.querySelectorAll('[data-manual-sale-item]')].map(row=>({
        product_id:Number(row.querySelector('[name="product_id"]').value),
        description:row.querySelector('[name="description"]').value,
        unit:row.querySelector('[name="unit"]').value,
        quantity:row.querySelector('[name="quantity"]').value,
        unit_price:row.querySelector('[name="unit_price"]').value,
        unit_cost:row.querySelector('[name="unit_cost"]').value,
        discount:row.querySelector('[name="discount"]').value||'0'
      }));
      if(items.some(item=>!item.product_id||!item.quantity||!item.unit_price))throw new Error('Preencha produto, quantidade e preço de venda em todos os itens.');
      const sale=await api('/api/sales/manual',{method:'POST',body:JSON.stringify({customer_id:Number(data.get('customer_id')),sold_at:data.get('sold_at'),due_date:data.get('due_date')||null,notes:data.get('notes'),items})});
      toast(`Venda ${sale.sale_number} registrada. ${Number(sale.cost_incomplete_items)>0?'Informe os custos pendentes para calcular o lucro.':'Custos registrados.'}`);
      await render('sales');
    },'Registrar venda');
    const rows=dialog.querySelector('#manualSaleItemRows');
    const addRow=(selectedProductId=null)=>{
      const row=document.createElement('div');row.className='order-item-editor';row.dataset.manualSaleItem='1';
      row.innerHTML=`<div class="form-grid">
        <label class="form-field full"><span>Produto *</span><select name="product_id" required><option value="">Selecione</option>${productOptions}</select></label>
        <label class="form-field full"><span>Descrição / identificação (opcional)</span><input name="description" maxlength="300" placeholder="Ex.: queijos variados Vereda da Serra"></label>
        <label class="form-field"><span>Unidade *</span><select name="unit"><option value="kg">Quilograma (kg)</option><option value="piece">Peça</option></select></label>
        <label class="form-field"><span>Quantidade *</span><input name="quantity" type="number" min="0.001" step="0.001" value="1.000" required></label>
        <label class="form-field"><span>Preço de venda por unidade (R$) *</span><input name="unit_price" type="number" min="0.01" step="0.01" required placeholder="62,20"></label>
        <label class="form-field"><span>Custo por unidade (R$)</span><input name="unit_cost" type="number" min="0" step="0.01" placeholder="Opcional"></label>
        <label class="form-field"><span>Desconto (R$)</span><input name="discount" type="number" min="0" step="0.01" value="0.00"></label>
        </div><div class="order-item-top"><small>Este item não movimentará o estoque.</small><button type="button" class="table-action danger" data-remove-manual-item>Remover item</button></div>`;
      rows.appendChild(row);
      const productSelect=row.querySelector('[name="product_id"]');
      const unitSelect=row.querySelector('[name="unit"]');
      const priceInput=row.querySelector('[name="unit_price"]');
      const fillPrice=()=>{const option=productSelect.selectedOptions[0];if(!option)return;const cents=unitSelect.value==='kg'?option.dataset.priceKg:option.dataset.pricePiece;priceInput.value=cents!==''&&cents!==undefined?(Number(cents)/100).toFixed(2):'';};
      productSelect.addEventListener('change',()=>{const option=productSelect.selectedOptions[0];if(option?.dataset.saleUnit)unitSelect.value=option.dataset.saleUnit;fillPrice();});
      unitSelect.addEventListener('change',()=>{const quantityInput=row.querySelector('[name="quantity"]');quantityInput.step=unitSelect.value==='piece'?'1':'0.001';quantityInput.min=unitSelect.value==='piece'?'1':'0.001';if(unitSelect.value==='piece'&&Number(quantityInput.value)%1!==0)quantityInput.value='1';fillPrice();});
      row.querySelector('[data-remove-manual-item]').addEventListener('click',()=>row.remove());
      if(selectedProductId){productSelect.value=String(selectedProductId);productSelect.dispatchEvent(new Event('change'));}
    };
    dialog.querySelector('#addManualSaleItem').addEventListener('click',()=>addRow());
    addRow(stockless.find(product=>product.code==='DIVERSOS-AVULSO')?.id||stockless[0].id);
  }
  async function editManualSaleCost(saleId,item){
    const unit=item.unit==='kg'?'kg':'peça';
    const body=`<p class="form-hint">Informe o custo de aquisição por ${unit}. Esse valor será usado para recalcular o custo da mercadoria vendida e a lucratividade histórica.</p>
      <div class="form-grid"><label class="form-field"><span>Custo por ${unit} (R$) *</span><input name="unit_cost" type="number" min="0" step="0.01" required></label></div>`;
    modal('Informar custo de aquisição',body,async data=>{
      await api(`/api/sales/${saleId}/items/${item.id}/cost`,{method:'PATCH',body:JSON.stringify({unit_cost:data.get('unit_cost')})});
      toast('Custo atualizado. Os relatórios de lucratividade foram recalculados.');
      await render('sales');
    },'Salvar custo');
  }
  async function showSale(id){
    const result=await api(`/api/sales/${id}`);
    const rows=result.items.map(item=>`<tr><td><strong>${esc(item.product_name)}</strong>${item.description?`<small class="table-sub">${esc(item.description)}</small>`:''}</td><td>${esc(qty(item.unit==='kg'?item.weight_grams:item.quantity_pieces,item.unit))}</td><td>${money(item.unit_price_cents)}</td><td>${money(item.discount_cents)}</td><td>${Number(item.cost_is_known)===1?money(item.cost_snapshot_cents):'<span class="status-pill pending">Custo pendente</span>'}${result.origin==='manual_sale'?`<div><button type="button" class="table-action" data-edit-cost="${item.id}">Informar / corrigir custo</button></div>`:''}</td></tr>`).join('');
    const body=`<div class="supplier-detail-strip"><div><span class="supplier-detail-label">Cliente</span><strong>${esc(result.customer_name)}</strong></div><div><span class="supplier-detail-label">Data</span><strong>${esc(result.sold_at)}</strong></div><div><span class="supplier-detail-label">Origem</span><strong>${result.origin==='manual_sale'?'Venda avulsa/histórica':'Entrega confirmada'}</strong></div></div>
      <div class="table-wrap"><table class="data-table"><thead><tr><th>Produto</th><th>Quantidade</th><th>Preço unit.</th><th>Desconto</th><th>Custo de aquisição</th></tr></thead><tbody>${rows}</tbody></table></div>
      <div class="order-total-line"><span>Valor faturado</span><strong>${money(result.total_cents)}</strong></div>
      ${result.costs_incomplete?`<p class="form-hint">${result.cost_incomplete_items} item(ns) sem custo informado. O lucro bruto e o resultado líquido do período permanecerão pendentes até completar esses custos.</p>`:''}
      <p class="form-hint">Conta a receber #${result.receivable_id}. Os recebimentos devem ser registrados no módulo Financeiro.</p>`;
    const dialog=modal(`Venda ${result.sale_number}`,body,()=>{},'Fechar');
    const btn=dialog.querySelector('[type="submit"]');btn.type='button';btn.addEventListener('click',()=>dialog.close());
    dialog.querySelectorAll('[data-edit-cost]').forEach(button=>button.addEventListener('click',()=>{const item=result.items.find(row=>row.id===Number(button.dataset.editCost));if(item)editManualSaleCost(result.id,item);}));
  }
  async function render(tab='deliveries',sortPreference=null){
    const isSales=tab==='sales';
    main.innerHTML=`<section class="page-heading catalog-page-heading"><div><div class="eyebrow">DISTRIBUIÇÃO · ETAPA 7</div><h1>Vendas e entregas</h1><p>Confirme entregas integrais ou parciais ou registre vendas avulsas/históricas sem movimentação de estoque.</p></div>${isSales?'<div class="heading-actions"><button class="primary-btn" id="newManualSaleBtn">＋ Registrar venda avulsa/histórica</button></div>':'<div class="heading-actions"><button class="primary-btn" id="newDeliveryBtn">＋ Nova entrega</button></div>'}</section>
      <div class="heading-actions delivery-tab-row"><button class="${!isSales?'primary-btn':'secondary-btn'}" id="deliveryTabBtn">Entregas</button><button class="${isSales?'primary-btn':'secondary-btn'}" id="salesTabBtn">Vendas faturadas</button></div>
      <div class="catalog-toolbar"><select id="deliverySort" aria-label="Ordenar registros"><option value="date_desc">Data: mais recente</option><option value="date_asc">Data: mais antiga</option><option value="customer">Cliente: A–Z</option><option value="value_desc">Maior faturamento</option><option value="value_asc">Menor faturamento</option><option value="status">Situação</option></select></div>
      <section class="panel catalog-panel"><div class="panel-heading"><div><h2>${isSales?'Vendas registradas':'Entregas registradas'}</h2><p id="deliveriesCount">Carregando...</p></div></div><div class="table-wrap" id="deliveryTable"></div></section>
      <footer class="page-footer"><span>DE MINAS ERP</span><span>Vendas por entrega e vendas avulsas</span><span>Etapa 7 · Distribuição</span></footer>`;
    document.getElementById('deliveryTabBtn').addEventListener('click',()=>render('deliveries'));
    document.getElementById('salesTabBtn').addEventListener('click',()=>render('sales'));
    document.getElementById('deliverySort').value=sortPreference||'date_desc';
    document.getElementById('deliverySort').addEventListener('change',event=>render(tab,event.target.value));
    if(!isSales)document.getElementById('newDeliveryBtn').addEventListener('click',()=>newDelivery().catch(err=>toast(err.message,'error')));
    if(isSales)document.getElementById('newManualSaleBtn').addEventListener('click',()=>newManualSale().catch(err=>toast(err.message,'error')));
    const table=document.getElementById('deliveryTable');
    try{
      let rows=await api(isSales?'/api/sales':'/api/deliveries');
      const sort=document.getElementById('deliverySort').value;
      rows=[...rows].sort((a,b)=>{const da=String(isSales?a.sold_at:(a.scheduled_at||a.delivered_at||''));const db=String(isSales?b.sold_at:(b.scheduled_at||b.delivered_at||''));const va=Number(a.total_cents||0),vb=Number(b.total_cents||0);if(sort==='date_asc')return da.localeCompare(db);if(sort==='customer')return String(a.customer_name).localeCompare(String(b.customer_name),'pt-BR');if(sort==='value_desc')return vb-va;if(sort==='value_asc')return va-vb;if(sort==='status')return String(a.status).localeCompare(String(b.status));return db.localeCompare(da);});
      document.getElementById('deliveriesCount').textContent=`${rows.length} registro(s)`;
      if(isSales){
        table.innerHTML=rows.length?`<table class="data-table"><thead><tr><th>Venda</th><th>Cliente</th><th>Pedido</th><th>Data</th><th>Origem</th><th>Faturado</th><th>Lucro bruto</th><th>Ações</th></tr></thead><tbody>${rows.map(row=>`<tr><td><strong>${esc(row.sale_number)}</strong></td><td>${esc(row.customer_name)}</td><td>${esc(row.order_number)}</td><td>${esc(row.sold_at)}</td><td>${row.origin==='manual_sale'?'Avulsa / histórica':'Entrega'}</td><td>${money(row.total_cents)}</td><td>${row.costs_incomplete?'Custo pendente':money(row.total_cents-row.cost_cents)}</td><td><button class="table-action" data-sale="${row.id}">Detalhes</button></td></tr>`).join('')}</tbody></table>`:'<div class="empty-state"><strong>Nenhuma venda registrada</strong><p>Confirme uma entrega ou registre uma venda avulsa/histórica.</p></div>';
      }else{
        table.innerHTML=rows.length?`<table class="data-table"><thead><tr><th>Entrega</th><th>Pedido</th><th>Cliente</th><th>Data prevista</th><th>Situação</th><th>Faturamento</th><th>Ações</th></tr></thead><tbody>${rows.map(row=>`<tr><td><strong>${esc(row.delivery_number)}</strong></td><td>${esc(row.order_number)}</td><td>${esc(row.customer_name)}</td><td>${esc(row.scheduled_at||'—')}</td><td><span class="status-pill ${row.status==='confirmed'?'active':row.status==='cancelled'?'inactive':'pending'}">${esc(statusMap[row.status]||row.status)}</span></td><td>${row.sale_number?`${esc(row.sale_number)} · ${money(row.total_cents)}`:'—'}</td><td class="row-actions"><button class="table-action" data-detail="${row.id}">Visualizar</button>${['draft','preparing'].includes(row.status)?`<button class="table-action good" data-confirm="${row.id}">Confirmar entrega</button><button class="table-action danger" data-cancel="${row.id}">Cancelar</button>`:''}</td></tr>`).join('')}</tbody></table>`:'<div class="empty-state"><strong>Nenhuma entrega registrada</strong><p>Crie a primeira entrega a partir de um pedido confirmado.</p></div>';
      }
      table.querySelectorAll('[data-detail]').forEach(btn=>btn.addEventListener('click',()=>showDelivery(btn.dataset.detail).catch(err=>toast(err.message,'error'))));
      table.querySelectorAll('[data-confirm]').forEach(btn=>btn.addEventListener('click',()=>confirmDelivery(btn.dataset.confirm).catch(err=>toast(err.message,'error'))));
      table.querySelectorAll('[data-cancel]').forEach(btn=>btn.addEventListener('click',()=>cancelDelivery(btn.dataset.cancel).catch(err=>toast(err.message,'error'))));
      table.querySelectorAll('[data-sale]').forEach(btn=>btn.addEventListener('click',()=>showSale(btn.dataset.sale).catch(err=>toast(err.message,'error'))));
    }catch(err){table.innerHTML='<p class="form-hint">Não foi possível carregar os registros.</p>';toast(err.message,'error');}
  }
  window.DeliveriesUI={render};
})();
