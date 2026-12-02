(() => {
  const main = document.getElementById('mainContent');
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[char]));
  const brl = (cents) => cents===null||cents===undefined?'—':new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(Number(cents)/100);
  const dateNow = () => { const d=new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };
  const dateLabel = (value) => value ? new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeZone:'UTC'}).format(new Date(`${String(value).slice(0,10)}T12:00:00Z`)) : '—';
  const statusLabel = (status) => ({open:'Em aberto',partial:'Parcialmente pago',paid:'Pago',overdue:'Em atraso',cancelled:'Cancelado',pending:'Pendente',planned:'Planejada',in_progress:'Em andamento',completed:'Concluída'}[status] || status || '—');
  const statusClass = (status) => status === 'paid' || status === 'completed' ? 'active' : status === 'overdue' || status === 'cancelled' ? 'inactive' : 'pending';

  async function api(url, options = {}) {
    const response = await fetch(url, { ...options, headers: { Accept:'application/json', ...(options.body ? {'Content-Type':'application/json'} : {}), ...(options.headers || {}) } });
    let envelope; try { envelope = await response.json(); } catch { throw new Error('O servidor retornou uma resposta inválida.'); }
    if (!response.ok || !envelope.success) throw new Error(envelope.error?.message || `Falha na operação (${response.status}).`);
    return envelope.data;
  }
  function toast(message, type='success') {
    let node = document.getElementById('financeToast');
    if (!node) { node=document.createElement('div'); node.id='financeToast'; node.className='catalog-toast'; document.body.appendChild(node); }
    node.textContent=message; node.dataset.type=type; node.classList.add('visible'); clearTimeout(toast.timer); toast.timer=setTimeout(()=>node.classList.remove('visible'),3500);
  }
  function openDialog(title, body, onSubmit, submitLabel='Salvar') {
    document.getElementById('financeDialog')?.remove();
    const dialog=document.createElement('dialog'); dialog.id='financeDialog'; dialog.className='catalog-dialog';
    dialog.innerHTML=`<form class="dialog-form"><div class="dialog-heading"><div><div class="eyebrow">DE MINAS ERP · FINANCEIRO</div><h2>${esc(title)}</h2></div><button type="button" class="icon-btn" data-close>×</button></div><div class="dialog-body">${body}</div><div class="dialog-actions"><button type="button" class="secondary-btn" data-close>Cancelar</button><button type="submit" class="primary-btn">${esc(submitLabel)}</button></div></form>`;
    document.body.appendChild(dialog);
    dialog.querySelectorAll('[data-close]').forEach((button)=>button.addEventListener('click',()=>dialog.close()));
    dialog.addEventListener('click',(event)=>{if(event.target===dialog)dialog.close();});
    dialog.querySelector('form').addEventListener('submit',async(event)=>{
      event.preventDefault(); const form=event.currentTarget; if(!form.reportValidity())return;
      const button=form.querySelector('button[type="submit"]'); button.disabled=true; button.textContent='Salvando...';
      try { await onSubmit(new FormData(form),form); dialog.close(); }
      catch(error){toast(error.message,'error');button.disabled=false;button.textContent=submitLabel;}
    });
    dialog.showModal(); return dialog;
  }
  function field(label,name,value='',options={}) {
    const {type='text',required=false,step='',min='',placeholder='',full=false}=options;
    return `<label class="form-field ${full?'full':''}"><span>${esc(label)}${required?' *':''}</span><input name="${esc(name)}" type="${type}" value="${esc(value)}" ${required?'required':''} ${step?`step="${step}"`:''} ${min!==''?`min="${min}"`:''} ${placeholder?`placeholder="${esc(placeholder)}"`:''}></label>`;
  }
  function select(label,name,items,{required=false,full=false,placeholder='Selecione'}={}) {
    return `<label class="form-field ${full?'full':''}"><span>${esc(label)}${required?' *':''}</span><select name="${esc(name)}" ${required?'required':''}><option value="">${esc(placeholder)}</option>${items.map(item=>`<option value="${esc(item.value)}">${esc(item.label)}</option>`).join('')}</select></label>`;
  }
  function dateRange() {
    const now=new Date(); const from=`${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-01`;
    return `<div class="finance-period"><label class="form-field"><span>De</span><input id="financeFrom" type="date" value="${from}"></label><label class="form-field"><span>Até</span><input id="financeTo" type="date" value="${dateNow()}"></label><button class="secondary-btn" id="financeApplyPeriod" type="button">Aplicar período</button></div>`;
  }
  function periodQuery() {
    return `from=${encodeURIComponent(document.getElementById('financeFrom')?.value || '')}&to=${encodeURIComponent(document.getElementById('financeTo')?.value || '')}`;
  }
  function pageHeader(eyebrow,title,description,action='') {
    return `<section class="page-heading catalog-page-heading"><div><div class="eyebrow">${esc(eyebrow)}</div><h1>${esc(title)}</h1><p>${esc(description)}</p></div>${action}</section>`;
  }
  function metric(label,value,foot,icon='wallet') {
    return `<article class="metric-card"><div class="metric-top"><span>${esc(label)}</span><span class="metric-icon green">${icon==='wallet'?'R$':icon==='clock'?'◷':icon==='chart'?'↗':'−'}</span></div><div class="metric-value finance-metric-value">${brl(value)}</div><div class="metric-foot">${esc(foot)}</div></article>`;
  }
  function tabs(items,active) {
    return `<div class="finance-tabs">${items.map(item=>`<button type="button" class="finance-tab ${item.id===active?'active':''}" data-finance-tab="${item.id}">${esc(item.label)}</button>`).join('')}</div>`;
  }
  function statusPill(status) { return `<span class="status-pill ${statusClass(status)}">${esc(statusLabel(status))}</span>`; }

  let currentTab='receivables';
  async function render() {
    main.innerHTML=`${pageHeader('GESTÃO FINANCEIRA','Financeiro','Contas a receber, contas a pagar, pagamentos e resultado econômico.','<button class="secondary-btn" id="paymentMethodsBtn">Formas de pagamento</button>')}
      ${dateRange()}
      <section class="metric-grid finance-summary-grid" id="financeSummary"><div class="empty-state"><strong>Calculando indicadores...</strong></div></section>
      ${tabs([{id:'receivables',label:'A receber'},{id:'payables',label:'A pagar'},{id:'cash',label:'Fluxo de caixa'},{id:'result',label:'Resultado'}],currentTab)}
      <section id="financeContent"><div class="panel"><div class="empty-state"><strong>Carregando financeiro...</strong></div></div></section>
      <footer class="page-footer"><span>DE MINAS ERP</span><span>Valores em centavos no SQLite · pagamentos independentes</span><span>Etapa 8 · Financeiro</span></footer>`;
    document.getElementById('financeApplyPeriod').addEventListener('click',()=>loadAll().catch(error=>toast(error.message,'error')));
    document.getElementById('paymentMethodsBtn').addEventListener('click',()=>openPaymentMethods().catch(error=>toast(error.message,'error')));
    main.querySelectorAll('[data-finance-tab]').forEach(button=>button.addEventListener('click',()=>{currentTab=button.dataset.financeTab;renderTab().catch(error=>toast(error.message,'error'));}));
    await loadAll();
  }
  async function loadAll() {
    const summary=await api(`/api/finance/summary?${periodQuery()}`);
    document.getElementById('financeSummary').innerHTML=[
      metric('Faturamento no período',summary.revenue_cents,'Vendas por entrega confirmada','chart'),
      metric('Lucro bruto',summary.gross_profit_cents,'Receita menos custo das mercadorias','chart'),
      metric('Resultado líquido',summary.net_result_cents,'Após despesas por competência','chart'),
      metric('A receber',summary.receivables_open_cents,`${brl(summary.receivables_overdue_cents)} em atraso`,'clock'),
      metric('A pagar',summary.payables_open_cents,`${brl(summary.payables_overdue_cents)} em atraso`,'clock'),
      metric('Fluxo líquido de caixa',summary.net_cash_flow_cents,`Entradas ${brl(summary.cash_inflows_cents)} · saídas ${brl(summary.cash_outflows_cents)}`,'wallet')
    ].join('');
    await renderTab();
  }
  async function renderTab() {
    main.querySelectorAll('[data-finance-tab]').forEach(button=>button.classList.toggle('active',button.dataset.financeTab===currentTab));
    const target=document.getElementById('financeContent');
    if(currentTab==='receivables') await renderReceivables(target);
    else if(currentTab==='payables') await renderPayables(target);
    else if(currentTab==='cash') await renderCash(target);
    else await renderResult(target);
  }

  async function openPaymentMethods() {
    const methods=await api('/api/finance/payment-methods');
    const rows=methods.map(row=>`<div class="finance-category-row"><span>${esc(row.name)}</span><span>${row.is_active?'Ativa':'Inativa'}</span>${row.is_active?`<button type="button" class="table-action danger" data-deactivate-method="${row.id}">Desativar</button>`:`<button type="button" class="table-action good" data-activate-method="${row.id}">Reativar</button>`}</div>`).join('');
    const body=`<div class="finance-inline-form"><input id="newPaymentMethodName" placeholder="Nova forma de pagamento" maxlength="80"><button type="button" class="primary-btn" id="addPaymentMethodBtn">Adicionar</button></div><div class="finance-category-list">${rows}</div>`;
    const node=openDialog('Formas de pagamento',body,async()=>{},'Fechar');
    node.querySelector('#addPaymentMethodBtn').addEventListener('click',async()=>{const name=node.querySelector('#newPaymentMethodName').value.trim();if(!name){toast('Informe o nome da forma de pagamento.','error');return;}try{await api('/api/finance/payment-methods',{method:'POST',body:JSON.stringify({name})});toast('Forma de pagamento cadastrada.');node.close();await openPaymentMethods();}catch(error){toast(error.message,'error');}});
    node.querySelectorAll('[data-deactivate-method],[data-activate-method]').forEach(button=>button.addEventListener('click',async()=>{const id=button.dataset.deactivateMethod||button.dataset.activateMethod;const active=Boolean(button.dataset.activateMethod);try{await api(`/api/finance/payment-methods/${id}/status`,{method:'PATCH',body:JSON.stringify({active})});toast(active?'Forma reativada.':'Forma desativada.');node.close();await openPaymentMethods();}catch(error){toast(error.message,'error');}}));
  }

  async function renderReceivables(target) {
    const rows=await api(`/api/finance/receivables?status=all&${periodQuery()}`);
    const body=rows.length?`<div class="table-wrap"><table class="data-table"><thead><tr><th>Venda / entrega</th><th>Cliente</th><th>Data</th><th>Vencimento</th><th>Total</th><th>Recebido</th><th>Saldo</th><th>Situação</th><th>Ações</th></tr></thead><tbody>${rows.map(row=>`<tr><td><strong>${esc(row.sale_number)}</strong><small class="table-sub">${esc(row.delivery_number)}</small></td><td>${esc(row.customer_name)}</td><td>${dateLabel(row.sold_at)}</td><td>${dateLabel(row.due_date)}</td><td>${brl(row.total_cents)}</td><td>${brl(row.paid_cents)}</td><td><strong>${brl(row.balance_cents)}</strong></td><td>${statusPill(row.status)}</td><td class="row-actions"><button class="table-action good" data-action="receive" data-id="${row.id}" data-balance="${row.balance_cents}" data-customer="${row.customer_id}" ${row.balance_cents<=0?'disabled':''}>Receber</button><button class="table-action" data-action="due" data-id="${row.id}" data-date="${esc(row.due_date||'')}">Vencimento</button><button class="table-action" data-action="history" data-id="${row.id}">Histórico</button></td></tr>`).join('')}</tbody></table></div>`:'<div class="empty-state"><strong>Nenhuma conta a receber encontrada</strong><p>As contas surgem automaticamente quando uma entrega é confirmada.</p></div>';
    target.innerHTML=`<article class="panel"><div class="panel-heading"><div><h2>Contas a receber</h2><p>Uma conta é gerada para cada entrega faturada. Recebimentos parciais são lançamentos separados.</p></div><span class="panel-period">${rows.length} conta(s)</span></div>${body}</article>`;
    target.querySelectorAll('[data-action]').forEach(button=>button.addEventListener('click',async()=>{
      try {
        const id=Number(button.dataset.id);
        if(button.dataset.action==='receive') await openCustomerPayment(id,Number(button.dataset.balance),Number(button.dataset.customer));
        if(button.dataset.action==='due') await openDueDate(id,button.dataset.date);
        if(button.dataset.action==='history') await openReceivableHistory(id);
      } catch(error){toast(error.message,'error');}
    }));
  }
  async function paymentMethodsOptions() {
    const methods=await api('/api/finance/payment-methods');
    return methods.filter(row=>row.is_active).map(row=>({value:row.id,label:row.name}));
  }
  async function openCustomerPayment(receivableId,balanceCents,customerId) {
    const methods=await paymentMethodsOptions();
    const body=`<div class="form-grid">${field('Valor recebido (R$)','amount',(balanceCents/100).toFixed(2),{type:'number',required:true,min:'0.01',step:'0.01'})}${field('Data do recebimento','paid_at',dateNow(),{type:'date',required:true})}${select('Forma de pagamento','payment_method_id',methods,{required:true})}${field('Referência / comprovante','reference','',{placeholder:'Opcional'})}<label class="form-field full"><span>Observações</span><textarea name="notes" rows="2"></textarea></label></div><p class="form-hint">O lançamento será acrescentado ao histórico. O valor não poderá ultrapassar o saldo pendente desta venda (${brl(balanceCents)}).</p>`;
    openDialog('Registrar recebimento do cliente',body,async(data)=>{
      await api('/api/finance/customer-payments',{method:'POST',body:JSON.stringify({customer_id:customerId,receivable_id:receivableId,amount:data.get('amount'),paid_at:data.get('paid_at'),payment_method_id:Number(data.get('payment_method_id')),reference:data.get('reference'),notes:data.get('notes')})});
      toast('Recebimento registrado.'); await loadAll();
    },'Registrar recebimento');
  }
  async function openDueDate(id,current) {
    openDialog('Definir vencimento',`<div class="form-grid">${field('Data de vencimento','due_date',current,{type:'date'})}</div><p class="form-hint">Deixe em branco se a venda não tiver vencimento definido. O status em atraso é calculado pelo saldo e pela data.</p>`,async(data)=>{
      await api(`/api/finance/receivables/${id}/due-date`,{method:'PATCH',body:JSON.stringify({due_date:data.get('due_date')})}); toast('Vencimento atualizado.'); await loadAll();
    });
  }
  async function openReceivableHistory(id) {
    const rows=await api(`/api/finance/receivables/${id}/payments`);
    const body=rows.length?`<div class="table-wrap"><table class="data-table"><thead><tr><th>Data</th><th>Valor alocado</th><th>Forma</th><th>Referência</th><th>Situação</th></tr></thead><tbody>${rows.map(row=>`<tr><td>${dateLabel(row.paid_at)}</td><td><strong>${brl(row.allocated_cents)}</strong></td><td>${esc(row.payment_method_name||'—')}</td><td>${esc(row.reference||row.notes||'—')}</td><td>${row.voided_at?'<span class="status-pill inactive">Estornado</span>':'<span class="status-pill active">Ativo</span>'}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty-state"><strong>Nenhum pagamento registrado.</strong></div>';
    openDialog('Histórico de recebimentos',body,async()=>{},'Fechar');
    const form=document.querySelector('#financeDialog form'); form.addEventListener('submit',event=>{event.preventDefault();document.getElementById('financeDialog').close();},{once:true});
    const submit=form.querySelector('button[type="submit"]');submit.type='button';submit.addEventListener('click',()=>document.getElementById('financeDialog').close());
  }
  async function renderPayables(target) {
    const [rows,purchases]=await Promise.all([api('/api/finance/payables?status=all'),api('/api/finance/payables/purchases-without-payable')]);
    const cards=rows.length?rows.map(row=>`<article class="finance-record-card"><div class="finance-record-head"><div><strong>${esc(row.description||row.purchase_number)}</strong><small>${esc(row.supplier_name)} · ${esc(row.purchase_number)} · compra ${dateLabel(row.ordered_at)}</small></div>${statusPill(row.status)}</div><div class="finance-record-values"><span>Total <strong>${brl(row.total_cents)}</strong></span><span>Pago <strong>${brl(row.total_paid_cents)}</strong></span><span>Saldo <strong>${brl(row.balance_cents)}</strong></span></div><div class="table-wrap"><table class="data-table"><thead><tr><th>Parcela</th><th>Vencimento</th><th>Valor</th><th>Pago</th><th>Saldo</th><th>Situação</th><th>Ação</th></tr></thead><tbody>${row.installments.map(item=>`<tr><td>${item.installment_number}</td><td>${dateLabel(item.due_date)}</td><td>${brl(item.amount_cents)}</td><td>${brl(item.paid_cents)}</td><td><strong>${brl(item.balance_cents)}</strong></td><td>${statusPill(item.status)}</td><td>${item.balance_cents>0?`<button class="table-action good" data-action="pay-installment" data-id="${item.id}" data-balance="${item.balance_cents}" data-supplier="${row.supplier_id}">Pagar</button>`:'—'}</td></tr>`).join('')}</tbody></table></div></article>`).join(''):'<div class="empty-state"><strong>Nenhuma conta a pagar cadastrada.</strong><p>Gere uma obrigação financeira a partir de uma compra registrada.</p></div>';
    target.innerHTML=`<article class="panel"><div class="panel-heading"><div><h2>Contas a pagar dos fornecedores</h2><p>Gere a obrigação da compra e registre pagamentos parciais por parcela.</p></div><button class="primary-btn" id="newPayableBtn" ${purchases.length?'':'disabled'}>＋ Gerar conta a pagar</button></div>${cards}</article>`;
    document.getElementById('newPayableBtn').addEventListener('click',()=>openNewPayable(purchases));
    target.querySelectorAll('[data-action="pay-installment"]').forEach(button=>button.addEventListener('click',()=>openSupplierPayment(Number(button.dataset.id),Number(button.dataset.balance),Number(button.dataset.supplier)).catch(error=>toast(error.message,'error'))));
  }
  function openNewPayable(purchases) {
    if(!purchases.length){toast('Todas as compras já possuem conta a pagar.','error');return;}
    const options=purchases.map(row=>({value:row.id,label:`${row.purchase_number} · ${row.supplier_name} · ${brl(row.total_estimated_cents)}`}));
    const body=`<div class="form-grid">${select('Compra / fornecedor','purchase_order_id',options,{required:true,full:true})}${field('Valor da obrigação (R$)','total','',{type:'number',required:true,min:'0.01',step:'0.01'})}${field('Primeiro vencimento','first_due_date',dateNow(),{type:'date',required:true})}${field('Quantidade de parcelas','installments','1',{type:'number',required:true,min:'1',step:'1'})}${field('Intervalo entre parcelas (dias)','interval_days','30',{type:'number',required:true,min:'1',step:'1'})}<label class="form-field full"><span>Descrição</span><input name="description" placeholder="Opcional"></label></div><p class="form-hint">O sistema divide o valor total em parcelas iguais e ajusta os centavos na última parcela. Confira o valor com a nota ou cobrança do fornecedor.</p>`;
    const dialog=openDialog('Gerar conta a pagar',body,async(data)=>{
      await api('/api/finance/payables',{method:'POST',body:JSON.stringify({purchase_order_id:Number(data.get('purchase_order_id')),total:data.get('total'),first_due_date:data.get('first_due_date'),installments:Number(data.get('installments')),interval_days:Number(data.get('interval_days')),description:data.get('description')})});
      toast('Conta a pagar criada.'); await loadAll();
    },'Gerar conta');
    const purchaseSelect=dialog.querySelector('[name="purchase_order_id"]'); const total=dialog.querySelector('[name="total"]');
    const sync=()=>{const selected=purchases.find(row=>row.id===Number(purchaseSelect.value));if(selected)total.value=(Number(selected.total_estimated_cents)/100).toFixed(2);};
    purchaseSelect.addEventListener('change',sync); sync();
  }
  async function openSupplierPayment(installmentId,balanceCents,supplierId) {
    const methods=await paymentMethodsOptions();
    const body=`<div class="form-grid">${field('Valor pago (R$)','amount',(balanceCents/100).toFixed(2),{type:'number',required:true,min:'0.01',step:'0.01'})}${field('Data do pagamento','paid_at',dateNow(),{type:'date',required:true})}${select('Forma de pagamento','payment_method_id',methods,{required:true})}${field('Referência / comprovante','reference','')}<label class="form-field full"><span>Observações</span><textarea name="notes" rows="2"></textarea></label></div><p class="form-hint">Saldo máximo desta parcela: ${brl(balanceCents)}.</p>`;
    openDialog('Registrar pagamento ao fornecedor',body,async(data)=>{
      await api('/api/finance/supplier-payments',{method:'POST',body:JSON.stringify({supplier_id:supplierId,installment_id:installmentId,amount:data.get('amount'),paid_at:data.get('paid_at'),payment_method_id:Number(data.get('payment_method_id')),reference:data.get('reference'),notes:data.get('notes')})});
      toast('Pagamento do fornecedor registrado.'); await loadAll();
    },'Registrar pagamento');
  }
  async function renderCash(target) {
    const rows=await api(`/api/finance/cashflow?${periodQuery()}&type=all`);
    const body=rows.length?`<div class="table-wrap"><table class="data-table"><thead><tr><th>Data</th><th>Movimento</th><th>Origem</th><th>Forma</th><th>Valor</th></tr></thead><tbody>${rows.map(row=>`<tr><td>${dateLabel(row.transaction_date)}</td><td>${row.transaction_type==='inflow'?'<span class="cash-in">Entrada</span>':'<span class="cash-out">Saída</span>'}</td><td>${esc(row.source_label||row.source_type)}</td><td>${esc(row.payment_method_name||'—')}</td><td><strong>${brl(row.amount_cents)}</strong></td></tr>`).join('')}</tbody></table></div>`:'<div class="empty-state"><strong>Nenhuma movimentação de caixa no período.</strong><p>O caixa registra somente dinheiro efetivamente recebido ou pago.</p></div>';
    target.innerHTML=`<article class="panel"><div class="panel-heading"><div><h2>Fluxo de caixa</h2><p>Entradas e saídas efetivas. Contas em aberto não alteram o caixa.</p></div><span class="panel-period">${rows.length} lançamento(s)</span></div>${body}</article>`;
  }
  async function renderResult(target) {
    const [summary,rows]=await Promise.all([api(`/api/finance/summary?${periodQuery()}`),api(`/api/finance/profitability/customers?${periodQuery()}`)]);
    const table=rows.length?`<div class="table-wrap"><table class="data-table"><thead><tr><th>Cliente</th><th>Receita</th><th>Custo mercadoria</th><th>Lucro bruto</th><th>Rateio viagens</th><th>Contribuição após viagem</th></tr></thead><tbody>${rows.map(row=>`<tr><td><strong>${esc(row.customer_name)}</strong></td><td>${brl(row.revenue_cents)}</td><td>${brl(row.cogs_cents)}</td><td>${brl(row.gross_profit_cents)}</td><td>${brl(row.trip_cost_cents)}</td><td><strong>${brl(row.contribution_after_trip_cents)}</strong></td></tr>`).join('')}</tbody></table></div>`:'<div class="empty-state"><strong>Não há vendas ou rateios no período.</strong></div>';
    target.innerHTML=`<article class="panel"><div class="panel-heading"><div><h2>Resultado econômico</h2><p>Competência das vendas e despesas, independentemente da data de recebimento ou pagamento.</p></div></div><div class="finance-result-grid"><div><span>Receita de vendas</span><strong>${brl(summary.revenue_cents)}</strong></div><div><span>Custo das mercadorias vendidas</span><strong>${brl(summary.cogs_cents)}</strong></div><div><span>Lucro bruto</span><strong>${brl(summary.gross_profit_cents)}</strong></div><div><span>Despesas operacionais</span><strong>${brl(summary.operating_expenses_cents)}</strong></div><div class="highlight"><span>Resultado líquido estimado</span><strong>${brl(summary.net_result_cents)}</strong></div></div><h3 class="history-section-title">Contribuição por cliente</h3>${table}${summary.costs_complete===false?`<div class="record-management-notice"><strong>Custos pendentes</strong><p>${Number(summary.costs_incomplete_items||0)} item(ns) de venda ainda não possuem custo de aquisição. O lucro bruto e o resultado líquido não serão apresentados como definitivos até informar esses custos.</p></div>`:''}<p class="form-hint">O custo das mercadorias é reconhecido na venda. Compras de estoque não são tratadas como despesa operacional. Rateios de viagem são demonstrados por cliente e não são somados novamente ao resultado geral.</p></article>`;
  }
  window.FinanceUI={render};
})();
