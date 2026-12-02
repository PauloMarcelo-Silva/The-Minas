(() => {
  const main=document.getElementById('mainContent');
  const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const brl=value=>value===null||value===undefined?'—':new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(Number(value)/100);
  const dateLabel=value=>value?new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeZone:'UTC'}).format(new Date(`${String(value).slice(0,10)}T12:00:00Z`)):'—';
  const labels={purchase:'Compra',delivery:'Venda / entrega',order:'Pedido de cliente',inventory_movement:'Movimentação de estoque',inventory_conversion:'Conversão de unidade',expense:'Despesa',trip:'Viagem',customer_payment:'Recebimento de cliente',supplier_payment:'Pagamento a fornecedor'};
  const statuses={planned:'Planejada',placed:'Pedido realizado',in_transit:'Em transporte',partially_received:'Parcialmente recebida',received:'Recebida',purchase_entry:'Entrada de compra',draft:'Rascunho',preparing:'Em preparação',confirmed:'Confirmada',cancelled:'Cancelado',partially_delivered:'Parcialmente entregue',delivered:'Entregue',opening:'Estoque inicial',adjustment_in:'Entrada manual',adjustment_out:'Saída manual',loss:'Perda',damage:'Avaria',sale_exit:'Saída por venda',conversion:'Conversão',pending:'Pendente',paid:'Paga',planned_trip:'Planejada',in_progress:'Em andamento',completed:'Concluída',recebido:'Recebido',pago:'Pago'};
  let currentType='all';
  async function api(url,options={}){
    const response=await fetch(url,{...options,headers:{Accept:'application/json',...(options.body?{'Content-Type':'application/json'}:{}),...(options.headers||{})}});
    const envelope=await response.json().catch(()=>null);
    if(!response.ok||!envelope?.success)throw new Error(envelope?.error?.message||`Falha na operação (${response.status}).`);
    return envelope.data;
  }
  function toast(message,type='success'){
    let node=document.getElementById('recordsToast');
    if(!node){node=document.createElement('div');node.id='recordsToast';node.className='catalog-toast';document.body.appendChild(node);}
    node.textContent=message;node.dataset.type=type;node.classList.add('visible');clearTimeout(toast.timer);toast.timer=setTimeout(()=>node.classList.remove('visible'),4000);
  }
  function openVoidDialog(row){
    document.getElementById('recordsVoidDialog')?.remove();
    const dialog=document.createElement('dialog');dialog.id='recordsVoidDialog';dialog.className='catalog-dialog';
    const stockText=row.type==='delivery'?'Confirmo que os produtos desta entrega retornaram ao estoque ou que a baixa foi registrada por engano e não ocorreu fisicamente.':'Confirmo que a saída/perda foi registrada por engano e que os produtos estão fisicamente disponíveis no estoque.';
    const stockCheck=row.requires_stock_return?`<label class="record-confirm-check"><input type="checkbox" name="stock_return_confirmed" required><span>${stockText}</span></label>`:'';
    const financeCheck=row.requires_financial_confirmation?`<label class="record-confirm-check"><input type="checkbox" name="financial_entry_error_confirmed" required><span>Confirmo que este lançamento financeiro foi registrado por engano e que não houve entrada/saída real de dinheiro. Se houve movimentação real, não devo estorná-la por esta opção.</span></label>`:'';
    dialog.innerHTML=`<form class="dialog-form"><div class="dialog-heading"><div><div class="eyebrow">DE MINAS ERP · CORREÇÃO SEGURA</div><h2>${row.is_cancelled?'Remover registro cancelado do histórico':'Excluir / estornar registro'}</h2></div><button type="button" class="icon-btn" data-close aria-label="Fechar">×</button></div><div class="dialog-body"><div class="record-void-summary"><strong>${esc(labels[row.type]||row.type)} · ${esc(row.reference)}</strong><span>${esc(row.party_name||'—')} · ${dateLabel(row.date)} · ${brl(row.amount_cents)}</span><p>${esc(row.description||'')}</p></div><div class="record-warning"><strong>Esta operação não apaga o histórico.</strong> O sistema registrará o motivo, criará os estornos necessários e manterá o registro original para auditoria.</div><label class="form-field full"><span>Motivo da correção *</span><textarea name="reason" rows="3" minlength="5" maxlength="500" required placeholder="Ex.: compra cadastrada em duplicidade, quantidade informada incorretamente..."></textarea></label>${stockCheck}${financeCheck}</div><div class="dialog-actions"><button type="button" class="secondary-btn" data-close>Voltar</button><button type="submit" class="danger-btn">${row.is_cancelled?'Remover do histórico':'Confirmar estorno'}</button></div></form>`;
    document.body.appendChild(dialog);
    dialog.querySelectorAll('[data-close]').forEach(btn=>btn.addEventListener('click',()=>dialog.close()));
    dialog.addEventListener('click',event=>{if(event.target===dialog)dialog.close();});
    dialog.querySelector('form').addEventListener('submit',async event=>{
      event.preventDefault();const form=event.currentTarget;if(!form.reportValidity())return;
      const data=new FormData(form);const button=form.querySelector('button[type="submit"]');button.disabled=true;button.textContent='Processando...';
      const body={reason:data.get('reason')};
      if(row.requires_stock_return)body.stock_return_confirmed=data.get('stock_return_confirmed')==='on';
      if(row.requires_financial_confirmation)body.financial_entry_error_confirmed=data.get('financial_entry_error_confirmed')==='on';
      try{
        await api(`/api/record-management/${encodeURIComponent(row.type)}/${row.id}/void`,{method:'POST',body:JSON.stringify(body)});
        dialog.close();toast('Registro corrigido. O histórico e os estornos foram preservados.');await load();
      }catch(error){toast(error.message,'error');button.disabled=false;button.textContent=row.is_cancelled?'Remover do histórico':'Confirmar estorno';}
    });
    dialog.showModal();
  }
  async function load(){
    const target=document.getElementById('recordManagementList');
    if(!target)return;
    target.innerHTML='<div class="empty-state"><strong>Consultando registros...</strong></div>';
    try{
      const rows=await api(`/api/record-management?type=${encodeURIComponent(currentType)}`);
      if(!rows.length){target.innerHTML='<div class="empty-state"><strong>Nenhum registro encontrado.</strong><p>Não há registros deste tipo disponíveis para correção.</p></div>';return;}
      target.innerHTML=`<div class="table-wrap"><table class="data-table record-management-table"><thead><tr><th>Tipo / referência</th><th>Data</th><th>Cliente / fornecedor / produto</th><th>Valor</th><th>Situação</th><th>Correção</th></tr></thead><tbody>${rows.map(row=>`<tr><td><strong>${esc(labels[row.type]||row.type)}</strong><span class="table-sub">${esc(row.reference)}</span><span class="table-sub">${esc(row.description||'')}</span></td><td>${dateLabel(row.date)}</td><td>${esc(row.party_name||'—')}</td><td>${brl(row.amount_cents)}</td><td><span class="status-pill ${row.can_void?'pending':'inactive'}">${esc(statuses[row.status]||row.status||'—')}</span></td><td>${row.can_void?`<button class="table-action danger" data-void="${row.type}" data-id="${row.id}">${row.is_cancelled?'Remover do histórico':'Excluir / estornar'}</button>`:`<span class="record-blocked" title="${esc(row.blocked_reason||'Não permitido')}">Bloqueado</span><small class="record-blocked-reason">${esc(row.blocked_reason||'Não permitido')}</small>`}</td></tr>`).join('')}</tbody></table></div>`;
      target.querySelectorAll('[data-void]').forEach(button=>button.addEventListener('click',()=>{const row=rows.find(item=>item.type===button.dataset.void&&item.id===Number(button.dataset.id));if(row)openVoidDialog(row);}));
    }catch(error){target.innerHTML=`<div class="empty-state"><strong>Não foi possível carregar os registros.</strong><p>${esc(error.message)}</p></div>`;}
  }
  async function loadHistory(){
    const target=document.getElementById('recordVoidHistory');if(!target)return;
    target.innerHTML='<div class="empty-state compact"><strong>Consultando histórico...</strong></div>';
    try{
      const rows=await api('/api/record-management/history?limit=200');
      target.innerHTML=rows.length?`<div class="table-wrap"><table class="data-table"><thead><tr><th>Data do estorno</th><th>Tipo / referência</th><th>Parte relacionada</th><th>Motivo</th></tr></thead><tbody>${rows.map(row=>`<tr><td>${dateLabel(row.created_at)}</td><td><strong>${esc(labels[row.entity_type]||row.entity_type)}</strong><span class="table-sub">${esc(row.reference)}</span></td><td>${esc(row.party_name||'—')}</td><td>${esc(row.reason)}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty-state compact"><strong>Nenhum estorno registrado.</strong></div>';
    }catch(error){target.innerHTML=`<div class="empty-state compact"><strong>Não foi possível carregar o histórico.</strong><p>${esc(error.message)}</p></div>`;}
  }
  function render(){
    main.innerHTML=`<section class="module-view records-management-page"><div class="module-hero"><div class="eyebrow">SISTEMA · ETAPA 9.3</div><h1>Correções de registros</h1><p>Localize registros lançados incorretamente e faça o cancelamento ou estorno com justificativa, preservando a rastreabilidade do ERP.</p></div>
      <section class="record-management-notice"><strong>Exclusão segura, não apagamento definitivo.</strong><p>Compras, vendas, entregas e movimentações financeiras podem afetar estoque, reservas, contas e relatórios. Por isso, o ERP mantém o registro original, registra o motivo e aplica os estornos necessários. Registros cancelados também podem ser removidos logicamente do histórico. Algumas correções ficam bloqueadas quando já existem dependências posteriores.</p></section>
      <section class="panel record-management-panel"><div class="record-management-toolbar"><div><h2>Registros disponíveis para correção</h2><p>Escolha o tipo para localizar o lançamento com erro.</p></div><label class="form-field"><span>Tipo de registro</span><select id="recordType"><option value="all">Todos os tipos</option><option value="purchase">Compras</option><option value="delivery">Vendas e entregas</option><option value="order">Pedidos de clientes</option><option value="inventory_movement">Movimentações de estoque</option><option value="inventory_conversion">Conversões de estoque</option><option value="expense">Despesas</option><option value="trip">Viagens</option><option value="customer_payment">Recebimentos de clientes</option><option value="supplier_payment">Pagamentos a fornecedores</option></select></label></div><div id="recordManagementList"><div class="empty-state"><strong>Carregando registros...</strong></div></div></section>
      <section class="panel record-management-panel"><div class="panel-heading"><div><h2>Histórico de estornos</h2><p>Registros corrigidos, motivo informado e data da operação.</p></div><button class="secondary-btn" id="refreshVoidHistory" type="button">Atualizar histórico</button></div><div id="recordVoidHistory"><div class="empty-state compact"><strong>Carregando histórico...</strong></div></div></section>
      <section class="record-management-guidance"><h3>Regras importantes</h3><ul><li>Uma compra recebida só pode ser estornada se o estoque correspondente ainda puder ser revertido sem desfazer movimentações posteriores.</li><li>Uma venda/entrega confirmada só pode ser estornada com confirmação de retorno da mercadoria e sem recebimentos ativos vinculados.</li><li>Para corrigir um recebimento ou pagamento lançado por engano, estorne primeiro o lançamento financeiro e confirme que não houve movimentação real de dinheiro.</li><li>Movimentações de entrada de compra e saída por venda devem ser corrigidas pela compra ou entrega de origem, não isoladamente.</li><li>Despesas e viagens vinculadas não são apagadas em cascata; cada registro relacionado é tratado separadamente.</li></ul></section>
      <footer class="page-footer"><span>DE MINAS ERP</span><span>Histórico preservado · motivo obrigatório</span><span>Correções de registros · Etapa 9.3</span></footer></section>`;
    document.getElementById('recordType').addEventListener('change',event=>{currentType=event.target.value;load();});
    document.getElementById('refreshVoidHistory').addEventListener('click',()=>loadHistory());
    load();loadHistory();
  }
  window.RecordManagementUI={render,refresh:load};
})();
