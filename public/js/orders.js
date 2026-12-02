(() => {
  const main = document.getElementById('mainContent');
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  const money = (cents) => cents === null || cents === undefined ? '—' : new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(cents) / 100);
  const fmtQty = (value, unit) => unit === 'kg' ? `${(Number(value || 0) / 1000).toLocaleString('pt-BR', { minimumFractionDigits: 3, maximumFractionDigits: 3 })} kg` : `${Number(value || 0).toLocaleString('pt-BR')} ${Number(value) === 1 ? 'peça' : 'peças'}`;
  const dateNow = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const statusLabel = (status) => ({ draft: 'Rascunho', confirmed: 'Confirmado', partially_delivered: 'Parcialmente entregue', delivered: 'Entregue', cancelled: 'Cancelado' }[status] || status);
  const statusClass = (status) => status === 'confirmed' ? 'active' : status === 'cancelled' ? 'inactive' : 'pending';
  const localDatePart = (value) => value ? String(value).slice(0, 10) : '—';
  const displayDate = (value) => { if(!value)return '—'; const raw=String(value); if(raw.includes('T')){const d=new Date(raw); if(!Number.isNaN(d.getTime())) return `${String(d.getDate()).padStart(2,'0')}/${String(d.getMonth()+1).padStart(2,'0')}/${d.getFullYear()}`;} return raw.slice(0,10).split('-').reverse().join('/'); };
  const currentMonth = () => { const d=new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`; };
  const sortOrders = (rows, mode) => [...rows].sort((a,b) => {
    const date=(x)=>String(x.expected_delivery_date||x.ordered_at||'');
    const created=(x)=>String(x.created_at||'');
    const value=(x)=>Number(x.estimated_total_cents||0);
    if(mode==='customer_asc') return String(a.customer_name||'').localeCompare(String(b.customer_name||''),'pt-BR');
    if(mode==='customer_desc') return String(b.customer_name||'').localeCompare(String(a.customer_name||''),'pt-BR');
    if(mode==='created_asc') return created(a).localeCompare(created(b));
    if(mode==='created_desc') return created(b).localeCompare(created(a));
    if(mode==='delivery_asc') return date(a).localeCompare(date(b));
    if(mode==='value_desc') return value(b)-value(a);
    if(mode==='value_asc') return value(a)-value(b);
    if(mode==='status') return String(a.status).localeCompare(String(b.status));
    return date(b).localeCompare(date(a));
  });

  async function api(url, options = {}) {
    const response = await fetch(url, { ...options, headers: { Accept: 'application/json', ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(options.headers || {}) } });
    let envelope;
    try { envelope = await response.json(); } catch { throw new Error('O servidor retornou uma resposta inválida.'); }
    if (!response.ok || !envelope.success) throw new Error(envelope.error?.message || `Falha na operação (${response.status}).`);
    return envelope.data;
  }

  function toast(message, type = 'success') {
    let el = document.getElementById('ordersToast');
    if (!el) { el = document.createElement('div'); el.id = 'ordersToast'; el.className = 'catalog-toast'; document.body.appendChild(el); }
    el.textContent = message; el.dataset.type = type; el.classList.add('visible');
    clearTimeout(toast.timer); toast.timer = setTimeout(() => el.classList.remove('visible'), 3500);
  }

  function openDialog(title, body, onSubmit, submitLabel = 'Salvar') {
    document.getElementById('ordersDialog')?.remove();
    const dialog = document.createElement('dialog'); dialog.id = 'ordersDialog'; dialog.className = 'catalog-dialog';
    dialog.innerHTML = `<form id="ordersDialogForm" class="dialog-form"><div class="dialog-heading"><div><div class="eyebrow">DE MINAS ERP · PEDIDOS</div><h2>${esc(title)}</h2></div><button type="button" class="icon-btn" data-close>×</button></div><div class="dialog-body">${body}</div><div class="dialog-actions"><button type="button" class="secondary-btn" data-close>Cancelar</button><button type="submit" class="primary-btn">${esc(submitLabel)}</button></div></form>`;
    document.body.appendChild(dialog);
    dialog.querySelectorAll('[data-close]').forEach((button) => button.addEventListener('click', () => dialog.close()));
    dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });
    dialog.querySelector('form').addEventListener('submit', async (event) => {
      event.preventDefault(); const form = event.currentTarget; if (!form.reportValidity()) return;
      const button = form.querySelector('button[type="submit"]'); button.disabled = true; button.textContent = 'Salvando...';
      try { await onSubmit(new FormData(form), form); dialog.close(); }
      catch (error) { toast(error.message, 'error'); button.disabled = false; button.textContent = submitLabel; }
    });
    dialog.showModal(); return dialog;
  }

  function selectOptions(rows, valueKey, labelFn, selected = '') {
    return rows.map((row) => `<option value="${esc(row[valueKey])}" ${String(row[valueKey]) === String(selected) ? 'selected' : ''}>${esc(labelFn(row))}</option>`).join('');
  }

  async function loadOrderReferences() {
    const [customers, products] = await Promise.all([api('/api/customers?status=active'), api('/api/products?status=active')]);
    return { customers, products };
  }

  function suggestedPrice(product, unit) {
    if (!product) return null;
    const direct = unit === 'kg' ? product.sale_price_kg_cents : product.sale_price_piece_cents;
    if (direct !== null && direct !== undefined) return Number(direct);
    const other = unit === 'kg' ? product.sale_price_piece_cents : product.sale_price_kg_cents;
    const grams = Number(product.default_weight_grams || 0);
    if (other === null || other === undefined || !grams) return null;
    return unit === 'kg' ? Math.round(Number(other) * 1000 / grams) : Math.round(Number(other) * grams / 1000);
  }

  function itemRow(products, item = {}) {
    const productId = item.product_id || item.productId || '';
    const product = products.find((row) => String(row.id) === String(productId));
    const unit = item.unit || product?.sale_unit || 'piece';
    const quantity = unit === 'piece' ? (item.quantity_pieces || item.quantity || '') : (item.weight_grams ? (Number(item.weight_grams) / 1000).toFixed(3) : item.weight_kg || '');
    const defaultPrice = suggestedPrice(product, unit);
    const price = item.quoted_unit_price_cents !== null && item.quoted_unit_price_cents !== undefined
      ? (Number(item.quoted_unit_price_cents) / 100).toFixed(2)
      : (item.unit_price || (defaultPrice !== null && defaultPrice !== undefined ? (Number(defaultPrice) / 100).toFixed(2) : ''));
    return `<div class="order-item-editor" data-order-item>
      <div class="order-item-top"><strong>Produto do pedido</strong><button type="button" class="table-action danger" data-remove-item>Remover item</button></div>
      <div class="form-grid">
        <label class="form-field full"><span>Produto *</span><select name="product_id" required><option value="">Selecione um produto</option>${selectOptions(products, 'id', (row) => `${row.name}${row.code ? ` · ${row.code}` : ''}`, productId)}</select></label>
        <label class="form-field"><span>Unidade *</span><select name="unit"><option value="piece" ${unit === 'piece' ? 'selected' : ''}>Peça</option><option value="kg" ${unit === 'kg' ? 'selected' : ''}>Quilograma (kg)</option></select></label>
        <label class="form-field"><span class="quantity-label">${unit === 'kg' ? 'Peso solicitado (kg) *' : 'Quantidade (peças) *'}</span><input name="quantity" type="number" min="0.001" step="${unit === 'kg' ? '0.001' : '1'}" value="${esc(quantity)}" required><small class="field-hint unit-hint">Selecione o produto para conferir as opções de unidade.</small></label>
        <label class="form-field"><span>Preço de referência (R$)</span><input name="unit_price" type="number" min="0" step="0.01" value="${esc(price)}" data-auto-price="${item.quoted_unit_price_cents !== null && item.quoted_unit_price_cents !== undefined || item.unit_price ? '0' : '1'}" placeholder="Usar preço padrão cadastrado"></label>
        <label class="form-field"><span>Observação do item</span><input name="item_notes" type="text" maxlength="500" value="${esc(item.notes || '')}" placeholder="Opcional"></label>
        <div class="field-hint full order-kg-estimate" data-piece-estimate></div>
      </div>
    </div>`;
  }

  function syncItemRow(row, products) {
    const productSelect = row.querySelector('[name="product_id"]');
    const unitSelect = row.querySelector('[name="unit"]');
    const quantityInput = row.querySelector('[name="quantity"]');
    const quantityLabel = row.querySelector('.quantity-label');
    const priceInput = row.querySelector('[name="unit_price"]');
    const unitHint = row.querySelector('.unit-hint');
    const pieceEstimate = row.querySelector('[data-piece-estimate]');
    priceInput.dataset.autoPrice = priceInput.dataset.autoPrice || '1';
    priceInput.addEventListener('input', () => { priceInput.dataset.autoPrice = '0'; });
    const sync = () => {
      const product = products.find((item) => String(item.id) === String(productSelect.value));
      const pieceOption = unitSelect.querySelector('option[value="piece"]');
      const kgOption = unitSelect.querySelector('option[value="kg"]');
      pieceOption.disabled = false;
      kgOption.disabled = false;
      if (product) {
        if (unitHint) unitHint.textContent = `Você pode pedir por peça ou por kg, independentemente da modalidade padrão de venda. ${product.default_weight_grams ? `Peso médio cadastrado: ${(Number(product.default_weight_grams)/1000).toLocaleString('pt-BR',{minimumFractionDigits:3,maximumFractionDigits:3})} kg/peça.` : 'Sem peso médio cadastrado; a conversão estimada não estará disponível.'}`;
      } else if (unitHint) unitHint.textContent = 'Selecione o produto para conferir as opções de unidade.';
      const isKg = unitSelect.value === 'kg';
      quantityLabel.textContent = isKg ? 'Peso solicitado (kg) *' : 'Quantidade (peças) *';
      quantityInput.step = isKg ? '0.001' : '1';
      quantityInput.min = isKg ? '0.001' : '1';
      if (!isKg && quantityInput.value && !Number.isInteger(Number(quantityInput.value))) quantityInput.value = '';
      if (priceInput.dataset.autoPrice === '1') {
        const price = suggestedPrice(product, unitSelect.value);
        priceInput.value = price === null || price === undefined ? '' : (Number(price) / 100).toFixed(2);
      }
      if (pieceEstimate) {
        if (product && isKg && product.default_weight_grams && quantityInput.value) {
          const grams = Math.round(Number(String(quantityInput.value).replace(',', '.')) * 1000);
          if (grams > 0) {
            const estimate = Math.max(1, Math.round(grams / Number(product.default_weight_grams)));
            pieceEstimate.textContent = `Estimativa: aproximadamente ${estimate} peça(s), considerando o peso padrão de ${(Number(product.default_weight_grams) / 1000).toLocaleString('pt-BR', { minimumFractionDigits: 3, maximumFractionDigits: 3 })} kg por peça.`;
          } else {
            pieceEstimate.textContent = 'Informe o peso em kg para estimar a quantidade de peças.';
          }
        } else if (product && isKg && !product.default_weight_grams) {
          pieceEstimate.textContent = 'Este produto não possui peso padrão por peça cadastrado. Por isso, a estimativa de peças não está disponível.';
        } else {
          pieceEstimate.textContent = '';
        }
      }
    };
    productSelect.addEventListener('change', sync); unitSelect.addEventListener('change', sync); quantityInput.addEventListener('input', sync); sync();
    row.querySelector('[data-remove-item]').addEventListener('click', () => row.remove());
  }

  async function openOrderForm(existing = null) {
    const refs = await loadOrderReferences();
    if (!refs.customers.length) { toast('Cadastre pelo menos um cliente ativo antes de criar pedidos.', 'error'); return; }
    if (!refs.products.length) { toast('Cadastre pelo menos um produto ativo antes de criar pedidos.', 'error'); return; }
    const createdLabel = existing?.created_at ? displayDate(existing.created_at) : 'Será registrado automaticamente ao salvar';
    const productOptions = refs.products.map((row) => `<option value="${esc(`${row.name}${row.code ? ` — ${row.code}` : ` — #${row.id}`}`)}"></option>`).join('');
    const body = `<div class="form-grid">
      <label class="form-field"><span>Cliente *</span><select name="customer_id" required><option value="">Selecione o cliente</option>${selectOptions(refs.customers, 'id', (row) => row.name, existing?.customer_id || '')}</select></label>
      <label class="form-field"><span>Data prevista de entrega *</span><input name="expected_delivery_date" type="date" value="${esc(existing?.expected_delivery_date || existing?.ordered_at || dateNow())}" required></label>
      <div class="form-field full"><span>Data do cadastro</span><div class="field-hint">${esc(createdLabel)} · registrada automaticamente e não altera a consolidação mensal.</div></div>
      <label class="form-field full"><span>Observações gerais</span><textarea name="notes" rows="2" maxlength="2000">${esc(existing?.notes || '')}</textarea></label>
    </div>
    <div class="order-product-search"><label class="form-field"><span>Pesquisar produto para adicionar</span><input id="orderProductSearch" type="search" list="orderProductOptions" placeholder="Digite o nome ou código do produto" autocomplete="off"><datalist id="orderProductOptions">${productOptions}</datalist></label><button type="button" class="secondary-btn" id="addSearchedProduct">＋ Adicionar encontrado</button></div>
    <div class="order-items-heading"><div><strong>Itens do pedido</strong><p>Escolha livremente peça ou kg para cada produto. A estimativa de preço pode ser convertida pelo peso médio cadastrado.</p></div><button type="button" class="secondary-btn" id="addOrderItem">＋ Adicionar item</button></div>
    <div id="orderItemEditors"></div>
    <p class="form-hint">A data prevista de entrega define o mês da consolidação. A data do cadastro é automática. O preço é uma referência congelada no pedido; o faturamento definitivo ocorre somente quando cada entrega for confirmada.</p>`;
    const dialog = openDialog(existing ? `Editar ${existing.order_number}` : 'Novo pedido', body, async (data) => {
      const items = [...dialog.querySelectorAll('[data-order-item]')].map((row) => {
        const unit = row.querySelector('[name="unit"]').value;
        const quantity = row.querySelector('[name="quantity"]').value;
        return {
          productId: Number(row.querySelector('[name="product_id"]').value), unit,
          ...(unit === 'piece' ? { quantity_pieces: Number(quantity) } : { weight_kg: quantity }),
          unit_price: row.querySelector('[name="unit_price"]').value,
          notes: row.querySelector('[name="item_notes"]').value
        };
      });
      const payload = { customerId: Number(data.get('customer_id')), expected_delivery_date: data.get('expected_delivery_date'), notes: data.get('notes'), items };
      if (existing) { await api(`/api/orders/${existing.id}`, { method: 'PUT', body: JSON.stringify(payload) }); toast('Pedido atualizado.'); }
      else { const created = await api('/api/orders', { method: 'POST', body: JSON.stringify(payload) }); toast(`Pedido ${created.order_number} criado como rascunho.`); }
      await renderOrders();
    }, existing ? 'Salvar alterações' : 'Criar pedido');
    const container = dialog.querySelector('#orderItemEditors');
    const addRow = (item = {}, scroll = true) => {
      container.insertAdjacentHTML('beforeend', itemRow(refs.products, item));
      const row = container.lastElementChild;
      syncItemRow(row, refs.products);
      if (scroll) requestAnimationFrame(() => row.scrollIntoView({ behavior: 'smooth', block: 'center' }));
      return row;
    };
    dialog.querySelector('#addOrderItem').addEventListener('click', () => addRow());
    const searchInput = dialog.querySelector('#orderProductSearch');
    const addSearched = () => {
      const value = searchInput.value.trim().toLocaleLowerCase('pt-BR');
      if (!value) { toast('Digite ou selecione um produto para adicionar.', 'error'); return; }
      const product = refs.products.find((row) => `${row.name}${row.code ? ` — ${row.code}` : ` — #${row.id}`}`.toLocaleLowerCase('pt-BR') === value)
        || refs.products.find((row) => row.name.toLocaleLowerCase('pt-BR') === value);
      if (!product) { toast('Selecione um produto existente na lista de sugestões.', 'error'); return; }
      addRow({ product_id: product.id, unit: product.sale_unit === 'kg' ? 'kg' : 'piece' });
      searchInput.value = '';
      searchInput.focus();
    };
    dialog.querySelector('#addSearchedProduct').addEventListener('click', addSearched);
    searchInput.addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); addSearched(); } });
    if (existing?.items?.length) existing.items.forEach((item) => addRow(item, false)); else addRow({}, false);
  }

  function orderDetailsHtml(order) {
    const rows = order.items.map((item) => `<tr><td><strong>${esc(item.product_name)}</strong><small class="table-sub">${esc(item.product_code || '')}</small></td><td>${item.unit === 'kg' ? fmtQty(item.weight_grams, 'kg') : fmtQty(item.quantity_pieces, 'piece')}</td><td>${money(item.quoted_unit_price_cents)} / ${item.unit === 'kg' ? 'kg' : 'peça'}</td><td>${money(item.estimated_total_cents)}</td></tr>`).join('');
    const reservationText = order.status === 'confirmed'
      ? `<p class="form-hint">Pedido confirmado. A demanda fica reservada até a confirmação da entrega em Vendas e entregas, quando o estoque é baixado e a venda registrada.</p>` : '';
    const history = order.status_history.map((row) => `<article class="history-item"><strong>${esc(statusLabel(row.to_status))}</strong><small>${esc(row.changed_at)}</small><p>${esc(row.notes || '')}</p></article>`).join('');
    return `<div class="supplier-detail-strip"><div><span class="supplier-detail-label">Cliente</span><strong>${esc(order.customer_name)}</strong></div><div><span class="supplier-detail-label">Cadastro</span><strong>${esc(displayDate(order.created_at))}</strong></div><div><span class="supplier-detail-label">Previsão de entrega</span><strong>${esc(displayDate(order.expected_delivery_date || order.ordered_at))}</strong></div><div><span class="supplier-detail-label">Situação</span><span class="status-pill ${statusClass(order.status)}">${esc(statusLabel(order.status))}</span></div></div>
      <div class="table-wrap"><table class="data-table"><thead><tr><th>Produto</th><th>Quantidade</th><th>Preço de referência</th><th>Estimativa</th></tr></thead><tbody>${rows}</tbody></table></div>
      <div class="order-total-line"><span>Valor estimado do pedido</span><strong>${money(order.estimated_total_cents)}</strong></div>
      ${order.price_incomplete ? '<p class="form-hint">Há itens sem preço cadastrado; o total estimado não foi calculado integralmente.</p>' : ''}${reservationText}
      ${order.notes ? `<p class="form-hint">Observações: ${esc(order.notes)}</p>` : ''}<h3 class="history-section-title">Histórico de situação</h3><div class="history-list">${history || '<p class="form-hint">Sem histórico adicional.</p>'}</div>`;
  }

  async function deleteCancelledOrder(orderId) {
    const order = await api(`/api/orders/${orderId}`);
    if (order.status !== 'cancelled') { toast('Somente pedidos cancelados podem ser excluídos por esta opção.', 'error'); return; }
    const body = `<p class="form-hint">O pedido ${esc(order.order_number)} será retirado da listagem operacional. O registro e o histórico permanecerão preservados para auditoria.</p><label class="form-field full"><span>Motivo da exclusão *</span><textarea name="reason" rows="3" minlength="5" maxlength="500" required placeholder="Ex.: pedido cancelado em duplicidade..."></textarea></label>`;
    openDialog(`Excluir pedido ${order.order_number}`, body, async (data) => {
      await api(`/api/record-management/order/${orderId}/void`, { method: 'POST', body: JSON.stringify({ reason: data.get('reason') }) });
      toast('Pedido excluído da listagem. Histórico preservado.');
      await renderOrders();
    }, 'Excluir registro');
  }

  async function renderOrders() {
    main.innerHTML = `<section class="page-heading catalog-page-heading"><div><div class="eyebrow">OPERAÇÃO COMERCIAL · ETAPA 9.2</div><h1>Pedidos dos clientes</h1><p>Registre a demanda dos clientes, informe a previsão de entrega e consolide as compras por mês e fornecedor.</p></div><div class="heading-actions"><button class="secondary-btn" id="showConsolidation">Reposição por período</button><button class="secondary-btn" id="showMonthlyConsolidation">Consolidação mensal</button><button class="primary-btn" id="newOrderBtn">＋ Novo pedido</button></div></section>
      <div class="catalog-toolbar"><label class="search-field"><span>⌕</span><input id="ordersSearch" type="search" placeholder="Buscar por número ou cliente"></label><select id="ordersStatus"><option value="all">Todas as situações</option><option value="draft">Rascunhos</option><option value="confirmed">Confirmados</option><option value="partially_delivered">Parcialmente entregues</option><option value="delivered">Entregues</option><option value="cancelled">Cancelados</option></select><select id="ordersSort" aria-label="Ordenar pedidos"><option value="delivery_desc">Entrega prevista: mais próxima</option><option value="delivery_asc">Entrega prevista: mais distante</option><option value="created_desc">Cadastro: mais recente</option><option value="created_asc">Cadastro: mais antigo</option><option value="customer_asc">Cliente: A–Z</option><option value="customer_desc">Cliente: Z–A</option><option value="value_desc">Maior valor estimado</option><option value="value_asc">Menor valor estimado</option><option value="status">Situação</option></select><button class="secondary-btn" id="searchOrdersBtn">Pesquisar</button></div>
      <section class="panel catalog-panel"><div class="panel-heading"><div><h2>Pedidos registrados</h2><p id="ordersCount">Carregando pedidos...</p></div></div><div id="ordersTable" class="table-wrap"><div class="empty-state"><strong>Carregando...</strong></div></div></section>
      <footer class="page-footer"><span>DE MINAS ERP</span><span>Data de cadastro automática · previsão de entrega editável</span><span>Etapa 9.3 · Pedidos</span></footer>`;
    const load = async () => {
      const q = document.getElementById('ordersSearch').value;
      const status = document.getElementById('ordersStatus').value;
      const rows = sortOrders(await api(`/api/orders?status=${encodeURIComponent(status)}&q=${encodeURIComponent(q)}`), document.getElementById('ordersSort').value);
      document.getElementById('ordersCount').textContent = `${rows.length} pedido(s) encontrado(s)`;
      document.getElementById('ordersTable').innerHTML = rows.length ? `<table class="data-table"><thead><tr><th>Pedido</th><th>Cliente</th><th>Cadastro</th><th>Previsão de entrega</th><th>Itens</th><th>Valor estimado</th><th>Situação</th><th>Ações</th></tr></thead><tbody>${rows.map((row) => `<tr>
        <td><strong>${esc(row.order_number)}</strong></td><td>${esc(row.customer_name)}</td><td>${esc(displayDate(row.created_at))}</td><td>${esc(displayDate(row.expected_delivery_date || row.ordered_at))}</td><td>${row.item_count}</td><td>${money(row.estimated_total_cents)}</td><td><span class="status-pill ${statusClass(row.status)}">${esc(statusLabel(row.status))}</span></td>
        <td class="row-actions"><button class="table-action" data-action="view" data-id="${row.id}">Visualizar</button><button class="table-action primary-link" data-action="copy" data-id="${row.id}">Copiar texto</button><button class="table-action" data-action="pdf" data-id="${row.id}">PDF</button><button class="table-action" data-action="png" data-id="${row.id}">PNG</button>${row.status === 'draft' ? `<button class="table-action" data-action="edit" data-id="${row.id}">Editar</button><button class="table-action good" data-action="confirm" data-id="${row.id}">Confirmar</button>` : ''}${['draft','confirmed'].includes(row.status) ? `<button class="table-action danger" data-action="cancel" data-id="${row.id}">Cancelar</button>` : ''}${row.status === 'cancelled' ? `<button class="table-action danger" data-action="delete-record" data-id="${row.id}">Excluir registro</button>` : ''}</td>
      </tr>`).join('')}</tbody></table>` : `<div class="empty-state"><strong>Nenhum pedido encontrado</strong><p>Cadastre o primeiro pedido de cliente para iniciar a consolidação.</p></div>`;
    };
    document.getElementById('newOrderBtn').addEventListener('click', () => openOrderForm().catch((e) => toast(e.message, 'error')));
    document.getElementById('searchOrdersBtn').addEventListener('click', () => load().catch((e) => toast(e.message, 'error')));
    document.getElementById('ordersStatus').addEventListener('change', () => load().catch((e) => toast(e.message, 'error')));
    document.getElementById('ordersSort').addEventListener('change', () => load().catch((e) => toast(e.message, 'error')));
    document.getElementById('ordersSearch').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); load().catch((err) => toast(err.message, 'error')); } });
    document.getElementById('showConsolidation').addEventListener('click', renderConsolidation);
    document.getElementById('showMonthlyConsolidation').addEventListener('click', renderMonthlyConsolidation);
    document.getElementById('ordersTable').addEventListener('click', async (event) => {
      const button = event.target.closest('button[data-action]'); if (!button) return;
      const id = button.dataset.id;
      try {
        if (button.dataset.action === 'view') {
          const order = await api(`/api/orders/${id}`);
          openDialog(`Pedido ${order.order_number}`, orderDetailsHtml(order), async () => {}, 'Fechar');
          const form = document.getElementById('ordersDialogForm'); form.addEventListener('submit', (e) => { e.preventDefault(); document.getElementById('ordersDialog').close(); }, { once: true });
          const submit = form.querySelector('button[type="submit"]'); submit.type = 'button'; submit.addEventListener('click', () => document.getElementById('ordersDialog').close());
          const actionRow = form.querySelector('.dialog-actions');
          for (const [label,action] of [['Copiar texto','copy'],['Gerar PDF','pdf'],['Gerar PNG','png']]) {
            const b = document.createElement('button'); b.type='button'; b.className='secondary-btn'; b.textContent=label;
            b.addEventListener('click',async()=>{ try { await window.OrderDocuments[action](id); toast(label==='Copiar texto'?'Texto copiado para o WhatsApp.':'Arquivo do pedido gerado.'); } catch(err) { toast(err.message,'error'); }});
            actionRow.prepend(b);
          }
        } else if (button.dataset.action === 'copy') {
          await window.OrderDocuments.copy(id); toast('Texto do pedido copiado para o WhatsApp.');
        } else if (button.dataset.action === 'pdf') {
          await window.OrderDocuments.pdf(id); toast('PDF do pedido gerado com data prevista e nome do cliente.');
        } else if (button.dataset.action === 'png') {
          await window.OrderDocuments.png(id); toast('Imagem PNG gerada com data prevista e nome do cliente.');
        } else if (button.dataset.action === 'edit') {
          const order = await api(`/api/orders/${id}`); await openOrderForm(order);
        } else if (button.dataset.action === 'confirm') {
          if (!confirm('Confirmar este pedido? A demanda será reservada e ficará aguardando a alocação física do estoque.')) return;
          await api(`/api/orders/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status: 'confirmed' }) }); toast('Pedido confirmado e demanda reservada.'); await load();
        } else if (button.dataset.action === 'cancel') {
          if (!confirm('Cancelar este pedido? As reservas ativas serão liberadas e o histórico será preservado.')) return;
          await api(`/api/orders/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status: 'cancelled' }) }); toast('Pedido cancelado.'); await load();
        } else if (button.dataset.action === 'delete-record') {
          if (!confirm('Excluir este pedido cancelado da listagem operacional? O histórico será preservado.')) return;
          await deleteCancelledOrder(id);
        }
      } catch (error) { toast(error.message, 'error'); }
    });
    try { await load(); } catch (error) { toast(error.message, 'error'); }
  }

  function monthlySupplierTable(group) {
    const rows = group.items.map((item) => {
      const requested = fmtQty(item.requested_quantity, item.unit);
      const delivered = fmtQty(item.delivered_quantity, item.unit);
      const remaining = fmtQty(item.outstanding_quantity, item.unit);
      const stock = fmtQty(item.stock_available, item.unit);
      const pending = fmtQty(item.pending_purchase, item.unit);
      const suggested = fmtQty(item.suggested_to_buy, item.unit);
      const conversion = item.unit === 'piece'
        ? (item.estimated_weight_from_pieces_grams ? `~${(item.estimated_weight_from_pieces_grams/1000).toLocaleString('pt-BR',{minimumFractionDigits:3,maximumFractionDigits:3})} kg` : '—')
        : (item.estimated_pieces_from_weight !== null ? `~${item.estimated_pieces_from_weight} peças` : 'Sem peso médio');
      return `<tr>
        <td><strong>${esc(item.product_name)}</strong><small class="table-sub">${esc(item.product_code || `Produto #${item.product_id}`)} · ${item.order_count} pedido(s) / ${item.customer_count} cliente(s)</small></td>
        <td>${requested}</td><td>${esc(conversion)}</td><td>${delivered}</td><td>${remaining}</td><td>${stock}</td><td>${pending}</td>
        <td><strong class="suggested-quantity">${suggested}</strong></td><td>${money(item.estimated_revenue_cents)}${item.unpriced_item_count ? `<small class="table-sub">${item.unpriced_item_count} item(ns) sem preço</small>` : ''}</td>
      </tr>`;
    }).join('');
    return `<div class="table-wrap"><table class="data-table monthly-consolidation-table"><thead><tr><th>Produto</th><th>Solicitado</th><th>Conversão estimada</th><th>Já entregue</th><th>Saldo dos clientes</th><th>Estoque livre</th><th>Compra pendente</th><th>Sugerido comprar</th><th>Faturamento bruto estimado</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }

  async function fetchMonthlySupplierDocument(supplierId, month, year) {
    const query = new URLSearchParams({ month: String(month), year: String(year) });
    const response = await fetch(`/api/consolidation/monthly/supplier/${supplierId}/share?${query}`, { headers: { Accept: 'application/json' } });
    const envelope = await response.json();
    if (!response.ok || !envelope.success) throw new Error(envelope.error?.message || 'Não foi possível gerar o documento do fornecedor.');
    return envelope.data;
  }
  function downloadMonthlyBlob(blob, filename) {
    const url = URL.createObjectURL(blob); const link = document.createElement('a');
    link.href = url; link.download = filename; document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
  }
  async function monthlySupplierCopy(supplierId, month, year) {
    const doc = await fetchMonthlySupplierDocument(supplierId, month, year);
    if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(doc.text);
    else {
      const area = document.createElement('textarea'); area.value = doc.text; area.style.position='fixed'; area.style.opacity='0'; document.body.appendChild(area); area.select();
      const ok = document.execCommand('copy'); area.remove(); if (!ok) throw new Error('O navegador não permitiu copiar o texto.');
    }
  }
  async function monthlySupplierPdf(supplierId, month, year) {
    const query = new URLSearchParams({ month: String(month), year: String(year) });
    const doc = await fetchMonthlySupplierDocument(supplierId, month, year);
    const response = await fetch(`/api/consolidation/monthly/supplier/${supplierId}/document.pdf?${query}`);
    if (!response.ok) throw new Error('Não foi possível gerar o PDF do fornecedor.');
    downloadMonthlyBlob(await response.blob(), `${doc.filename_base}.pdf`);
  }
  async function monthlySupplierPng(supplierId, month, year) {
    const doc = await fetchMonthlySupplierDocument(supplierId, month, year);
    const width = 1200, padding = 72, maxWidth = width - padding * 2;
    const measure = document.createElement('canvas').getContext('2d');
    const entries = [];
    const add = (text, font='27px Arial', color='#263f33', height=42, gap=0) => {
      measure.font = font; let line = '';
      for (const word of String(text).split(/\s+/)) {
        const candidate = line ? `${line} ${word}` : word;
        if (line && measure.measureText(candidate).width > maxWidth) { entries.push({text:line,font,color,height}); line=word; }
        else line=candidate;
      }
      if (line) entries.push({text:line,font,color,height});
      if (gap) entries.push({text:'',font,color,height:gap});
    };
    for (const line of doc.text.split('\n')) {
      const isHeader = line === 'PRODUTOS' || line.startsWith('Faturamento bruto estimado dos produtos:');
      add(line, isHeader ? 'bold 28px Arial' : '25px Arial', isHeader ? '#173b31' : '#31473b', isHeader ? 48 : 40, line ? 0 : 12);
    }
    const height = Math.min(15000, Math.max(820, 320 + entries.reduce((sum,row)=>sum+row.height,0) + 110));
    if (height >= 15000) throw new Error('Documento muito extenso para uma única imagem. Utilize o PDF.');
    const canvas = document.createElement('canvas'); canvas.width=width; canvas.height=height;
    const ctx=canvas.getContext('2d'); ctx.fillStyle='#fcfdfa'; ctx.fillRect(0,0,width,height);
    ctx.fillStyle='#173b31'; ctx.fillRect(0,0,width,220); ctx.fillStyle='#d2b37a'; ctx.fillRect(0,217,width,5);
    ctx.fillStyle='#fff'; ctx.font='bold 52px Arial'; ctx.fillText('DE MINAS',padding,105);
    ctx.fillStyle='#e5d8bd'; ctx.font='26px Arial'; ctx.fillText('PEDIDO CONSOLIDADO AO FORNECEDOR',padding,155);
    let y=275;
    for (const entry of entries) { ctx.font=entry.font; ctx.fillStyle=entry.color; ctx.textBaseline='top'; ctx.fillText(entry.text,padding,y); y+=entry.height; }
    ctx.fillStyle='#dfe9df'; ctx.fillRect(padding,height-85,width-padding*2,2);
    ctx.fillStyle='#718176'; ctx.font='20px Arial'; ctx.fillText('Documento de planejamento · Conferir quantidades antes de efetivar a compra',padding,height-55);
    const blob = await new Promise((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(new Error('Falha ao gerar imagem PNG.')),'image/png'));
    downloadMonthlyBlob(blob,`${doc.filename_base}.png`);
  }

  async function renderMonthlyConsolidation() {
    let monthDefault = currentMonth();
    try {
      const upcomingOrders = await api('/api/orders?status=all');
      const nextOrder = upcomingOrders.filter(row => (row.expected_delivery_date || row.ordered_at || '') >= dateNow())
        .sort((a,b)=>String(a.expected_delivery_date||a.ordered_at).localeCompare(String(b.expected_delivery_date||b.ordered_at)))[0];
      if (nextOrder) monthDefault = String(nextOrder.expected_delivery_date || nextOrder.ordered_at).slice(0,7);
    } catch {}
    main.innerHTML = `<section class="page-heading catalog-page-heading"><div><div class="eyebrow">PLANEJAMENTO DE COMPRAS · ETAPA 9.2</div><h1>Consolidação mensal</h1><p>Some os pedidos dos clientes pelo mês e ano da previsão de entrega e organize a necessidade por fornecedor.</p></div><div class="heading-actions"><button class="secondary-btn" id="backOrdersBtn">← Pedidos</button></div></section>
      <section class="panel catalog-panel consolidation-filters"><div class="filter-inline"><label class="form-field"><span>Mês de referência</span><input id="monthlyPeriod" type="month" value="${monthDefault}"></label><button class="primary-btn" id="refreshMonthly">Consolidar mês</button></div><p class="form-hint">A data de cadastro não define o mês. A consolidação utiliza a data prevista de entrega informada em cada pedido. Inclui rascunhos, pedidos confirmados, parcialmente entregues e entregues; exclui pedidos cancelados ou logicamente excluídos.</p></section>
      <section class="metric-grid monthly-summary-grid"><article class="metric-card"><div class="metric-top">Faturamento bruto estimado</div><div class="metric-value" id="monthlyRevenue">—</div><div class="metric-foot">Soma dos preços de referência dos pedidos</div></article><article class="metric-card"><div class="metric-top">Peças solicitadas</div><div class="metric-value" id="monthlyPieces">—</div><div class="metric-foot" id="monthlyPieceWeight">Peso estimado: —</div></article><article class="metric-card"><div class="metric-top">Quilogramas solicitados</div><div class="metric-value" id="monthlyKg">—</div><div class="metric-foot" id="monthlyKgPieces">Peças estimadas: —</div></article><article class="metric-card"><div class="metric-top">Pedidos / clientes</div><div class="metric-value" id="monthlyOrdersCustomers">—</div><div class="metric-foot" id="monthlyIncomplete">Preços pendentes: —</div></article></section>
      <section class="panel catalog-panel"><div class="panel-heading"><div><h2>Pedidos consolidados por fornecedor</h2><p id="monthlyConsolidationCount">Selecione o mês para calcular.</p></div></div><div id="monthlySupplierGroups"><div class="empty-state"><strong>Selecione um mês e clique em Consolidar mês.</strong></div></div></section>
      <section class="panel catalog-panel"><div class="panel-heading"><div><h2>Produtos sem fornecedor definido</h2><p>Vínculo ausente ou mais de um fornecedor sem preferência configurada.</p></div></div><div id="monthlyUnassigned"><div class="empty-state compact"><strong>Nenhum item pendente de vínculo.</strong></div></div></section>
      <footer class="page-footer"><span>DE MINAS ERP</span><span>Quantidades em peças e kg são separadas</span><span>Etapa 9.3 · Consolidação mensal</span></footer>`;
    const load = async () => {
      const value = document.getElementById('monthlyPeriod').value;
      if (!/^\d{4}-\d{2}$/.test(value)) { toast('Selecione um mês e ano válidos.', 'error'); return; }
      const [year,month] = value.split('-').map(Number);
      const data = await api(`/api/consolidation/monthly?month=${month}&year=${year}`);
      const s = data.summary;
      document.getElementById('monthlyRevenue').textContent = money(s.estimated_revenue_cents);
      document.getElementById('monthlyPieces').textContent = Number(s.requested_pieces||0).toLocaleString('pt-BR');
      document.getElementById('monthlyPieceWeight').textContent = `Peso estimado: ${(Number(s.estimated_weight_from_pieces_grams||0)/1000).toLocaleString('pt-BR',{minimumFractionDigits:3,maximumFractionDigits:3})} kg`;
      document.getElementById('monthlyKg').textContent = `${(Number(s.requested_weight_grams||0)/1000).toLocaleString('pt-BR',{minimumFractionDigits:3,maximumFractionDigits:3})} kg`;
      document.getElementById('monthlyKgPieces').textContent = s.estimated_pieces_from_weight ? `Peças estimadas: ${Number(s.estimated_pieces_from_weight).toLocaleString('pt-BR')}` : 'Peças estimadas: sem peso médio cadastrado';
      document.getElementById('monthlyOrdersCustomers').textContent = `${s.order_count} / ${s.customer_count}`;
      document.getElementById('monthlyIncomplete').textContent = `Itens sem preço: ${s.unpriced_item_count}`;
      document.getElementById('monthlyConsolidationCount').textContent = `${s.product_unit_lines} linha(s) de produto/unidade · ${s.order_count} pedido(s) · ${s.customer_count} cliente(s) · ${data.from} a ${data.to}`;
      const assigned = data.suppliers.filter(group => group.supplier_id !== null);
      const unassigned = data.suppliers.filter(group => group.supplier_id === null);
      document.getElementById('monthlySupplierGroups').innerHTML = assigned.length ? assigned.map(group => `<article class="monthly-supplier-card"><div class="monthly-supplier-heading"><div><h3>${esc(group.supplier_name)}</h3><p>${group.items.length} linha(s) de produto · ${group.requested_pieces} peça(s) · ${(group.requested_weight_grams/1000).toLocaleString('pt-BR',{minimumFractionDigits:3,maximumFractionDigits:3})} kg</p><strong>Faturamento bruto estimado: ${money(group.estimated_revenue_cents)}</strong>${group.unpriced_item_count?`<small class="table-sub">${group.unpriced_item_count} item(ns) sem preço de referência</small>`:''}</div><div class="monthly-supplier-actions"><button class="secondary-btn" data-monthly-doc="copy" data-supplier="${group.supplier_id}">Copiar pedido</button><button class="secondary-btn" data-monthly-doc="pdf" data-supplier="${group.supplier_id}">PDF</button><button class="secondary-btn" data-monthly-doc="png" data-supplier="${group.supplier_id}">PNG</button></div></div>${monthlySupplierTable(group)}</article>`).join('') : '<div class="empty-state"><strong>Nenhum pedido encontrado para este mês.</strong><p>Confira a data prevista de entrega dos pedidos cadastrados.</p></div>';
      document.getElementById('monthlyUnassigned').innerHTML = unassigned.length ? unassigned.map(group => `<article class="monthly-supplier-card unassigned"><div class="monthly-supplier-heading"><div><h3>${esc(group.supplier_name)}</h3><p>Vincule o produto a um fornecedor ou defina um fornecedor preferencial em Cadastros → Fornecedores.</p>${group.supplier_candidates?.length?`<small class="table-sub">Opções: ${esc(group.supplier_candidates.map(x=>x.supplier_name).join(', '))}</small>`:''}</div><strong>Faturamento estimado: ${money(group.estimated_revenue_cents)}</strong></div>${monthlySupplierTable(group)}</article>`).join('') : '<div class="empty-state compact"><strong>Todos os produtos possuem fornecedor definido.</strong></div>';
    };
    document.getElementById('backOrdersBtn').addEventListener('click', renderOrders);
    document.getElementById('refreshMonthly').addEventListener('click', () => load().catch(error => toast(error.message,'error')));
    document.getElementById('monthlySupplierGroups').addEventListener('click', async (event) => {
      const button = event.target.closest('[data-monthly-doc]'); if (!button) return;
      const [year,month] = document.getElementById('monthlyPeriod').value.split('-').map(Number);
      const supplierId = Number(button.dataset.supplier);
      try {
        if (button.dataset.monthlyDoc === 'copy') { await monthlySupplierCopy(supplierId,month,year); toast('Pedido consolidado copiado para o WhatsApp.'); }
        else if (button.dataset.monthlyDoc === 'pdf') { await monthlySupplierPdf(supplierId,month,year); toast('PDF do fornecedor gerado.'); }
        else { await monthlySupplierPng(supplierId,month,year); toast('Imagem PNG do fornecedor gerada.'); }
      } catch(error) { toast(error.message,'error'); }
    });
    document.getElementById('monthlyPeriod').addEventListener('change', () => load().catch(error => toast(error.message,'error')));
    await load().catch(error => toast(error.message,'error'));
  }

  async function renderConsolidation() {
    main.innerHTML = `<section class="page-heading catalog-page-heading"><div><div class="eyebrow">PLANEJAMENTO DE COMPRAS · ETAPA 4</div><h1>Consolidação da demanda</h1><p>Some os pedidos confirmados e calcule quanto será necessário comprar por produto.</p></div><div class="heading-actions"><button class="secondary-btn" id="backOrdersBtn">← Pedidos</button></div></section>
      <section class="panel catalog-panel consolidation-filters"><div class="filter-inline"><label class="form-field"><span>De</span><input id="consolidationFrom" type="date"></label><label class="form-field"><span>Até</span><input id="consolidationTo" type="date"></label><label class="check-field"><input id="includeDrafts" type="checkbox"> Incluir rascunhos (não confirmados)</label><button class="secondary-btn" id="refreshConsolidation">Atualizar</button></div></section>
      <section class="panel catalog-panel"><div class="panel-heading"><div><h2>Demanda consolidada</h2><p id="consolidationCount">Calculando...</p></div></div><div id="consolidationTable" class="table-wrap"><div class="empty-state"><strong>Carregando demanda...</strong></div></div></section>
      <p class="form-hint">O estoque disponível e as compras pendentes são lidos das tabelas operacionais existentes. Enquanto os módulos de compras e estoque não forem alimentados nas Etapas 5 e 6, esses valores poderão aparecer como zero. A confirmação do pedido registra a reserva de demanda; a alocação física ocorrerá no módulo de estoque.</p>
      <footer class="page-footer"><span>DE MINAS ERP</span><span>Fórmula: demanda + adicional − estoque − compras pendentes</span><span>Etapa 4 · Consolidação</span></footer>`;
    const load = async () => {
      const from = document.getElementById('consolidationFrom').value;
      const to = document.getElementById('consolidationTo').value;
      const includeDrafts = document.getElementById('includeDrafts').checked;
      const query = new URLSearchParams(); if (from) query.set('from', from); if (to) query.set('to', to); if (includeDrafts) query.set('includeDrafts', '1');
      const rows = await api(`/api/consolidation?${query.toString()}`);
      document.getElementById('consolidationCount').textContent = `${rows.length} linha(s) de produto/unidade`;
      document.getElementById('consolidationTable').innerHTML = rows.length ? `<table class="data-table consolidation-table"><thead><tr><th>Produto</th><th>Demanda</th><th>Estoque disponível</th><th>Compras pendentes</th><th>Adicional desejado</th><th>Sugerido comprar</th><th></th></tr></thead><tbody>${rows.map((row) => {
        const setting = row.replenishment_setting;
        const additionalText = !setting ? 'Não configurado' : setting.method === 'fixed' ? fmtQty(setting.fixed_quantity, row.unit) : `${(setting.percentage_basis_points / 100).toLocaleString('pt-BR')}% da demanda`;
        return `<tr><td><strong>${esc(row.product_name)}</strong><small class="table-sub">${esc(row.product_code || `Produto #${row.product_id}`)} · ${row.order_count} pedido(s) / ${row.customer_count} cliente(s)</small></td><td>${fmtQty(row.demand, row.unit)}</td><td>${fmtQty(row.stock_available, row.unit)}</td><td>${fmtQty(row.pending_purchase, row.unit)}</td><td>${esc(additionalText)}</td><td><strong class="suggested-quantity">${fmtQty(row.suggested_to_buy, row.unit)}</strong></td><td><button class="table-action" data-action="replenishment" data-id="${row.product_id}" data-unit="${row.unit}" data-setting='${esc(JSON.stringify(setting || {}))}'>Configurar adicional</button></td></tr>`;
      }).join('')}</tbody></table>` : `<div class="empty-state"><strong>Nenhuma demanda confirmada</strong><p>Crie e confirme pedidos para visualizar a consolidação.</p></div>`;
    };
    document.getElementById('backOrdersBtn').addEventListener('click', renderOrders);
    document.getElementById('refreshConsolidation').addEventListener('click', () => load().catch((e) => toast(e.message, 'error')));
    document.getElementById('consolidationTable').addEventListener('click', (event) => {
      const button = event.target.closest('button[data-action="replenishment"]'); if (!button) return;
      const productId = Number(button.dataset.id); const unit = button.dataset.unit; let setting = {};
      try { setting = JSON.parse(button.dataset.setting || '{}'); } catch {}
      const isKg = unit === 'kg'; const fixed = setting.method === 'fixed' ? (isKg ? (Number(setting.fixed_quantity || 0) / 1000).toFixed(3) : setting.fixed_quantity || '') : '';
      const percent = setting.method === 'percentage' ? (Number(setting.percentage_basis_points || 0) / 100).toFixed(2) : '';
      const body = `<div class="form-grid">${`<label class="form-field full"><span>Produto</span><input value="${esc(button.closest('tr').querySelector('td strong').textContent)}" disabled></label>`}<label class="form-field"><span>Unidade</span><input value="${isKg ? 'Quilograma (kg)' : 'Peça'}" disabled></label><label class="form-field"><span>Tipo de adicional</span><select name="method"><option value="fixed" ${setting.method !== 'percentage' ? 'selected' : ''}>Quantidade fixa</option><option value="percentage" ${setting.method === 'percentage' ? 'selected' : ''}>Percentual da demanda</option></select></label><label class="form-field full" data-fixed-wrap><span>${isKg ? 'Quantidade adicional (kg)' : 'Quantidade adicional (peças)'}</span><input name="fixed_quantity" type="number" min="0" step="${isKg ? '0.001' : '1'}" value="${esc(fixed)}" placeholder="0"></label><label class="form-field full" data-percent-wrap><span>Percentual adicional (%)</span><input name="percentage" type="number" min="0" max="1000" step="0.01" value="${esc(percent)}" placeholder="Ex.: 15"></label></div><p class="form-hint">O adicional é somado à demanda dos clientes antes de descontar estoque disponível e compras pendentes.</p>`;
      const dialog = openDialog('Estoque adicional desejado', body, async (data) => {
        const method = data.get('method');
        const payload = { unit, method };
        if (method === 'fixed') { if (isKg) payload.fixed_quantity_kg = data.get('fixed_quantity'); else payload.fixed_quantity = Number(data.get('fixed_quantity') || 0); }
        else payload.percentage = data.get('percentage');
        await api(`/api/products/${productId}/replenishment-settings`, { method: 'PUT', body: JSON.stringify(payload) }); toast('Estoque adicional configurado.'); await load();
      });
      const methodSelect = dialog.querySelector('[name="method"]');
      const sync = () => { dialog.querySelector('[data-fixed-wrap]').hidden = methodSelect.value !== 'fixed'; dialog.querySelector('[data-percent-wrap]').hidden = methodSelect.value !== 'percentage'; };
      methodSelect.addEventListener('change', sync); sync();
    });
    try { await load(); } catch (error) { toast(error.message, 'error'); }
  }

  window.OrdersUI = { render: renderOrders };
})();
