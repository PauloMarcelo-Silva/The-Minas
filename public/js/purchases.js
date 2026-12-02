(() => {
  const main = document.getElementById('mainContent');
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  const money = (cents) => cents === null || cents === undefined ? '—' : new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(cents) / 100);
  const fmtWeight = (grams) => `${(Number(grams || 0) / 1000).toLocaleString('pt-BR', { minimumFractionDigits: 3, maximumFractionDigits: 3 })} kg`;
  const fmtQty = (item) => item.unit === 'kg' ? fmtWeight(item.weight_grams) : `${Number(item.quantity_pieces || 0).toLocaleString('pt-BR')} ${Number(item.quantity_pieces || 0) === 1 ? 'peça' : 'peças'}`;
  const dateNow = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const statusLabel = (status) => ({ planned: 'Planejada', placed: 'Realizada', in_transit: 'Em transporte', partially_received: 'Recebimento parcial', received: 'Recebida', cancelled: 'Cancelada' }[status] || status);
  const statusClass = (status) => ({ planned: 'pending', placed: 'active', in_transit: 'active', partially_received: 'pending', received: 'good', cancelled: 'inactive' }[status] || 'pending');
  const sortPurchases = (rows, mode) => [...rows].sort((a,b)=>{ if(mode==='date_asc')return String(a.ordered_at).localeCompare(String(b.ordered_at)); if(mode==='supplier')return String(a.supplier_name).localeCompare(String(b.supplier_name),'pt-BR'); if(mode==='value_desc')return Number(b.total_estimated_cents)-Number(a.total_estimated_cents); if(mode==='value_asc')return Number(a.total_estimated_cents)-Number(b.total_estimated_cents); if(mode==='status')return String(a.status).localeCompare(String(b.status)); return String(b.ordered_at).localeCompare(String(a.ordered_at)); });

  async function api(url, options = {}) {
    const response = await fetch(url, { ...options, headers: { Accept: 'application/json', ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(options.headers || {}) } });
    let envelope;
    try { envelope = await response.json(); } catch { throw new Error('O servidor retornou uma resposta inválida.'); }
    if (!response.ok || !envelope.success) throw new Error(envelope.error?.message || `Falha na operação (${response.status}).`);
    return envelope.data;
  }

  function toast(message, type = 'success') {
    let el = document.getElementById('purchasesToast');
    if (!el) { el = document.createElement('div'); el.id = 'purchasesToast'; el.className = 'catalog-toast'; document.body.appendChild(el); }
    el.textContent = message; el.dataset.type = type; el.classList.add('visible');
    clearTimeout(toast.timer); toast.timer = setTimeout(() => el.classList.remove('visible'), 3500);
  }

  function openDialog(title, body, onSubmit, submitLabel = 'Salvar') {
    document.getElementById('purchasesDialog')?.remove();
    const dialog = document.createElement('dialog'); dialog.id = 'purchasesDialog'; dialog.className = 'catalog-dialog';
    dialog.innerHTML = `<form id="purchasesDialogForm" class="dialog-form"><div class="dialog-heading"><div><div class="eyebrow">DE MINAS ERP · COMPRAS</div><h2>${esc(title)}</h2></div><button type="button" class="icon-btn" data-close>×</button></div><div class="dialog-body">${body}</div><div class="dialog-actions"><button type="button" class="secondary-btn" data-close>Cancelar</button><button type="submit" class="primary-btn">${esc(submitLabel)}</button></div></form>`;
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

  async function loadSuppliers() {
    return api('/api/suppliers?status=active');
  }

  async function loadSupplierProducts(supplierId) {
    if (!supplierId) return [];
    return api(`/api/suppliers/${supplierId}/products?status=active`);
  }

  function purchaseItemRow(products, item = {}) {
    const productId = item.product_id || item.productId || '';
    const product = products.find((row) => String(row.id) === String(productId));
    const unit = item.unit || product?.purchase_unit || product?.supplier_cost_unit || product?.sale_unit || 'piece';
    const quantity = unit === 'piece' ? (item.quantity_pieces || '') : (item.weight_grams ? (Number(item.weight_grams) / 1000).toFixed(3) : item.weight_kg || '');
    const cost = item.unit_cost_cents !== undefined && item.unit_cost_cents !== null ? (Number(item.unit_cost_cents) / 100).toFixed(2) : (item.unit_cost || (product?.supplier_cost_cents !== null && product?.supplier_cost_cents !== undefined ? (Number(product.supplier_cost_cents) / 100).toFixed(2) : (product?.standard_cost_cents !== null && product?.standard_cost_cents !== undefined ? (Number(product.standard_cost_cents) / 100).toFixed(2) : '')));
    return `<div class="order-item-editor" data-purchase-item>
      <div class="order-item-top"><strong>Produto da compra</strong><button type="button" class="table-action danger" data-remove-item>Remover item</button></div>
      <div class="form-grid">
        <label class="form-field full"><span>Produto vinculado ao fornecedor *</span><select name="product_id" required><option value="">Selecione um produto</option>${selectOptions(products, 'id', (row) => `${row.name}${row.supplier_product_code ? ` · cód. ${row.supplier_product_code}` : row.code ? ` · ${row.code}` : ''}`, productId)}</select><small class="field-hint link-hint">Somente produtos já vinculados a este fornecedor aparecem nesta lista.</small></label>
        <label class="form-field"><span>Unidade *</span><select name="unit"><option value="piece" ${unit === 'piece' ? 'selected' : ''}>Peça</option><option value="kg" ${unit === 'kg' ? 'selected' : ''}>Quilograma (kg)</option></select></label>
        <label class="form-field"><span class="quantity-label">${unit === 'kg' ? 'Peso comprado (kg) *' : 'Quantidade (peças) *'}</span><input name="quantity" type="number" min="0.001" step="${unit === 'kg' ? '0.001' : '1'}" value="${esc(quantity)}" required><small class="field-hint unit-hint">Selecione o produto para conferir as opções de compra.</small></label>
        <label class="form-field"><span>Custo unitário (R$)</span><input name="unit_cost" type="number" min="0" step="0.01" value="${esc(cost)}" data-auto-cost="${item.unit_cost_cents !== undefined && item.unit_cost_cents !== null || item.unit_cost ? '0' : '1'}" placeholder="Usar custo do fornecedor"></label>
        <label class="form-field"><span>Observação do item</span><input name="item_notes" type="text" maxlength="500" value="${esc(item.notes || '')}" placeholder="Opcional"></label>
        <div class="field-hint full order-kg-estimate" data-piece-estimate></div>
      </div>
    </div>`;
  }

  function syncPurchaseItemRow(row, products) {
    const productSelect = row.querySelector('[name="product_id"]');
    const unitSelect = row.querySelector('[name="unit"]');
    const quantityInput = row.querySelector('[name="quantity"]');
    const quantityLabel = row.querySelector('.quantity-label');
    const unitHint = row.querySelector('.unit-hint');
    const pieceEstimate = row.querySelector('[data-piece-estimate]');
    const costInput = row.querySelector('[name="unit_cost"]');
    costInput.dataset.autoCost = costInput.dataset.autoCost || '1';
    costInput.addEventListener('input', () => { costInput.dataset.autoCost = '0'; });
    const sync = () => {
      const product = products.find((item) => String(item.id) === String(productSelect.value));
      // Compra é independente da modalidade de VENDA. Peça e kg estão sempre disponíveis.
      if (product) {
        if (unitHint) unitHint.textContent = 'Compra por peça ou kg, independentemente da unidade de venda. Informe o custo na unidade escolhida.';
      } else if (unitHint) unitHint.textContent = 'Selecione o produto para conferir as opções de compra.';
      const isKg = unitSelect.value === 'kg';
      quantityLabel.textContent = isKg ? 'Peso comprado (kg) *' : 'Quantidade (peças) *';
      quantityInput.step = isKg ? '0.001' : '1';
      quantityInput.min = isKg ? '0.001' : '1';
      if (!isKg && quantityInput.value && !Number.isInteger(Number(quantityInput.value))) quantityInput.value = '';
      if (costInput.dataset.autoCost === '1') {
        const baseCost = product ? (product.supplier_cost_cents ?? product.standard_cost_cents) : null;
        const baseUnit = product?.supplier_cost_cents !== null && product?.supplier_cost_cents !== undefined
          ? (product.supplier_cost_unit || product.cost_basis || unitSelect.value)
          : (product?.cost_basis || unitSelect.value);
        const chosenUnit = unitSelect.value;
        let cost = baseCost;
        if (cost !== null && cost !== undefined && baseUnit !== chosenUnit) {
          const grams = Number(product.default_weight_grams || 0);
          cost = grams > 0
            ? Math.round(chosenUnit === 'piece' ? cost * grams / 1000 : cost * 1000 / grams)
            : null;
          if (unitHint && cost !== null) unitHint.textContent += ' Custo convertido usando peso médio; confirme com a nota do fornecedor.';
          if (unitHint && cost === null) unitHint.textContent += ' Informe manualmente o custo nesta unidade (peso médio não cadastrado).';
        }
        costInput.value = cost === null || cost === undefined ? '' : (Number(cost) / 100).toFixed(2);
      }
      if (pieceEstimate) {
        if (product && isKg && product.default_weight_grams && quantityInput.value) {
          const grams = Math.round(Number(String(quantityInput.value).replace(',', '.')) * 1000);
          if (grams > 0) {
            const estimate = Math.max(1, Math.round(grams / Number(product.default_weight_grams)));
            pieceEstimate.textContent = `Estimativa: aproximadamente ${estimate} peça(s), considerando o peso padrão de ${(Number(product.default_weight_grams) / 1000).toLocaleString('pt-BR', { minimumFractionDigits: 3, maximumFractionDigits: 3 })} kg por peça.`;
          } else pieceEstimate.textContent = 'Informe o peso em kg para estimar a quantidade de peças.';
        } else if (product && isKg && !product.default_weight_grams) {
          pieceEstimate.textContent = 'Este produto não possui peso padrão por peça cadastrado. A estimativa de peças não está disponível.';
        } else pieceEstimate.textContent = '';
      }
    };
    productSelect.addEventListener('change', sync); unitSelect.addEventListener('change', sync); quantityInput.addEventListener('input', sync); sync();
    row.querySelector('[data-remove-item]').addEventListener('click', () => row.remove());
  }

  async function openPurchaseForm() {
    const suppliers = await loadSuppliers();
    if (!suppliers.length) { toast('Cadastre pelo menos um fornecedor ativo antes de criar compras.', 'error'); return; }
    const body = `<div class="form-grid">
      <label class="form-field"><span>Fornecedor *</span><select name="supplier_id" id="purchaseSupplierSelect" required><option value="">Selecione o fornecedor</option>${selectOptions(suppliers, 'id', (row) => row.name)}</select></label>
      <label class="form-field"><span>Data da compra *</span><input name="ordered_at" type="date" value="${esc(dateNow())}" required></label>
      <label class="form-field"><span>Previsão de recebimento</span><input name="expected_receipt_date" type="date"></label>
      <label class="form-field"><span>Condição de pagamento</span><input name="payment_terms" type="text" maxlength="200" placeholder="Ex.: 28 dias"></label>
      <label class="form-field"><span>Frete estimado (R$)</span><input name="freight_estimated" type="number" min="0" step="0.01"></label>
      <label class="form-field"><span>Situação inicial</span><select name="status"><option value="planned">Planejada</option><option value="placed">Realizada</option></select></label>
      <label class="form-field full"><span>Observações</span><textarea name="notes" rows="2" maxlength="2000"></textarea></label>
    </div>
    <div class="order-items-heading"><div><strong>Itens da compra</strong><p>Use apenas produtos já vinculados ao fornecedor. Para o catálogo do fornecedor, acesse Fornecedores → Gerenciar produtos.</p></div><button type="button" class="secondary-btn" id="addPurchaseItem">＋ Adicionar item</button></div>
    <div id="purchaseItemEditors"></div>
    <p class="form-hint">Ao escolher quantidade em kg, o sistema mostra a estimativa aproximada de peças, quando o produto possui peso padrão cadastrado.</p>`;
    const dialog = openDialog('Nova compra', body, async (data) => {
      const items = [...dialog.querySelectorAll('[data-purchase-item]')].map((row) => {
        const unit = row.querySelector('[name="unit"]').value;
        const quantity = row.querySelector('[name="quantity"]').value;
        return {
          productId: Number(row.querySelector('[name="product_id"]').value), unit,
          ...(unit === 'piece' ? { quantity_pieces: Number(quantity) } : { weight_kg: quantity }),
          unit_cost: row.querySelector('[name="unit_cost"]').value,
          notes: row.querySelector('[name="item_notes"]').value
        };
      });
      const payload = {
        supplierId: Number(data.get('supplier_id')),
        ordered_at: data.get('ordered_at'),
        expected_receipt_date: data.get('expected_receipt_date'),
        payment_terms: data.get('payment_terms'),
        freight_estimated: data.get('freight_estimated'),
        status: data.get('status'),
        notes: data.get('notes'),
        items
      };
      const created = await api('/api/purchases', { method: 'POST', body: JSON.stringify(payload) });
      toast(`Compra ${created.purchase_number} criada com sucesso.`);
      await renderPurchases();
    }, 'Criar compra');

    const supplierSelect = dialog.querySelector('#purchaseSupplierSelect');
    const container = dialog.querySelector('#purchaseItemEditors');
    let currentProducts = [];
    const addRow = (item = {}) => {
      container.insertAdjacentHTML('beforeend', purchaseItemRow(currentProducts, item));
      syncPurchaseItemRow(container.lastElementChild, currentProducts);
    };
    const reloadProducts = async () => {
      container.innerHTML = '';
      const supplierId = supplierSelect.value;
      currentProducts = supplierId ? await loadSupplierProducts(supplierId) : [];
      if (!supplierId) return;
      if (!currentProducts.length) {
        container.innerHTML = '<div class="empty-state compact"><strong>Este fornecedor ainda não possui produtos vinculados.</strong><p>Vá em Fornecedores → Gerenciar produtos para criar ou vincular itens.</p></div>';
        return;
      }
      addRow();
    };
    dialog.querySelector('#addPurchaseItem').addEventListener('click', () => {
      if (!currentProducts.length) { toast('Selecione um fornecedor com produtos vinculados.', 'error'); return; }
      addRow();
    });
    supplierSelect.addEventListener('change', () => reloadProducts().catch((error) => toast(error.message, 'error')));
  }

  function purchaseDetailsHtml(purchase) {
    const rows = purchase.items.map((item) => `<tr><td><strong>${esc(item.product_name)}</strong><small class="table-sub">${esc(item.supplier_product_code || item.product_code || '')}</small></td><td>${fmtQty(item)}</td><td>${money(item.unit_cost_cents)} / ${item.unit === 'kg' ? 'kg' : 'peça'}</td><td>${item.unit === 'kg' ? fmtWeight(item.remaining_weight_grams) : `${item.remaining_pieces} peça(s)`}</td><td>${money(item.subtotal_cents)}</td></tr>`).join('');
    const receiptRows = purchase.receipts.map((row) => `<tr><td><strong>${esc(row.receipt_number)}</strong></td><td>${esc(row.received_at)}</td><td>${esc(row.weighing_method)}</td><td>${money(row.freight_actual_cents ?? row.freight_calculated_cents)}</td></tr>`).join('');
    return `<div class="supplier-detail-strip"><div><span class="supplier-detail-label">Fornecedor</span><strong>${esc(purchase.supplier_name)}</strong></div><div><span class="supplier-detail-label">Data</span><strong>${esc(purchase.ordered_at)}</strong></div><div><span class="supplier-detail-label">Situação</span><span class="status-pill ${statusClass(purchase.status)}">${esc(statusLabel(purchase.status))}</span></div></div>
      <div class="table-wrap"><table class="data-table"><thead><tr><th>Produto</th><th>Quantidade</th><th>Custo</th><th>Saldo pendente</th><th>Subtotal</th></tr></thead><tbody>${rows}</tbody></table></div>
      <div class="order-total-line"><span>Total estimado da compra</span><strong>${money(purchase.total_estimated_cents)}</strong></div>
      ${purchase.notes ? `<p class="form-hint">Observações: ${esc(purchase.notes)}</p>` : ''}
      <h3 class="history-section-title">Recebimentos</h3>
      ${purchase.receipts.length ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>Recebimento</th><th>Data</th><th>Pesagem</th><th>Frete</th></tr></thead><tbody>${receiptRows}</tbody></table></div>` : '<p class="form-hint">Nenhum recebimento lançado até o momento.</p>'}
      <h3 class="history-section-title">Texto para pedido</h3>
      <div class="history-item"><pre class="plain-pre">${esc(purchase.share_text)}</pre></div>`;
  }

  async function openPurchaseDetails(id) {
    const purchase = await api(`/api/purchases/${id}`);
    const dialog = openDialog(`Compra ${purchase.purchase_number}`, purchaseDetailsHtml(purchase), async () => {}, 'Fechar');
    const form = dialog.querySelector('form');
    form.addEventListener('submit', (event) => { event.preventDefault(); dialog.close(); }, { once: true });
    const submit = form.querySelector('button[type="submit"]'); submit.type = 'button'; submit.addEventListener('click', () => dialog.close());
  }

  async function openReceiptForm(purchaseId) {
    const purchase = await api(`/api/purchases/${purchaseId}`);
    const pendingItems = purchase.items.filter((item) => item.unit === 'piece' ? item.remaining_pieces > 0 : item.remaining_weight_grams > 0);
    if (!pendingItems.length) { toast('Todos os itens desta compra já foram recebidos.', 'error'); return; }
    const body = `<div class="form-grid">
      <label class="form-field"><span>Data do recebimento *</span><input name="received_at" type="date" value="${esc(dateNow())}" required></label>
      <label class="form-field"><span>Método de pesagem *</span><select name="weighing_method"><option value="batch">Por lote</option><option value="individual">Individual</option><option value="both">Misto</option></select></label>
      <label class="form-field"><span>Frete por kg (R$)</span><input name="freight_rate_per_kg" type="number" min="0" step="0.01"></label>
      <label class="form-field"><span>Frete efetivo (R$)</span><input name="freight_actual" type="number" min="0" step="0.01"></label>
      <label class="form-field"><span>Outros custos diretos (R$)</span><input name="other_direct_costs" type="number" min="0" step="0.01"></label>
      <label class="form-field full"><span>Observações</span><textarea name="notes" rows="2" maxlength="2000"></textarea></label>
    </div>
    <div class="table-wrap"><table class="data-table"><thead><tr><th>Produto</th><th>Saldo pendente</th><th>Receber agora</th></tr></thead><tbody>${pendingItems.map((item) => `<tr data-pending-item data-id="${item.id}" data-unit="${item.unit}"><td><strong>${esc(item.product_name)}</strong></td><td>${item.unit === 'kg' ? fmtWeight(item.remaining_weight_grams) : `${item.remaining_pieces} peça(s)`}</td><td>${item.unit === 'kg' ? `<input name="receive_${item.id}" type="number" min="0.001" step="0.001" placeholder="kg">` : `<input name="receive_${item.id}" type="number" min="1" step="1" placeholder="peças">`}<input name="weights_${item.id}" type="text" placeholder="Pesos individuais (kg): 0.500; 0.520" style="margin-top:7px; min-width:250px; font-size:11px" title="Opcional para lote; obrigatório quando selecionar pesagem individual para recebimento por kg"></td></tr>`).join('')}</tbody></table></div>`;
    const dialog = openDialog(`Recebimento · ${purchase.purchase_number}`, body, async (_data, form) => {
      const items = [...form.querySelectorAll('[data-pending-item]')].map((row) => {
        const value = row.querySelector('input').value;
        if (!value) return null;
        const weights = row.querySelector(`[name="weights_${row.dataset.id}"]`)?.value || '';
        return row.dataset.unit === 'kg'
          ? { purchaseItemId: Number(row.dataset.id), weight_kg: value, piece_weights_kg: weights }
          : { purchaseItemId: Number(row.dataset.id), quantity_pieces: Number(value), piece_weights_kg: weights };
      }).filter(Boolean);
      if (!items.length) throw new Error('Informe pelo menos um item para o recebimento.');
      await api(`/api/purchases/${purchaseId}/receipts`, { method: 'POST', body: JSON.stringify({
        received_at: form.querySelector('[name="received_at"]').value,
        weighing_method: form.querySelector('[name="weighing_method"]').value,
        freight_rate_per_kg: form.querySelector('[name="freight_rate_per_kg"]').value,
        freight_actual: form.querySelector('[name="freight_actual"]').value,
        other_direct_costs: form.querySelector('[name="other_direct_costs"]').value,
        notes: form.querySelector('[name="notes"]').value,
        items
      }) });
      toast('Recebimento registrado com sucesso.');
      await renderPurchases();
    }, 'Registrar recebimento');
  }

  async function openShareText(id) {
    const result = await api(`/api/purchases/${id}/share-text`);
    const dialog = openDialog('Texto do pedido', `<label class="form-field full"><span>Copie o texto abaixo</span><textarea id="shareTextArea" rows="14">${esc(result.text)}</textarea></label><p class="form-hint">Ideal para enviar pedido por WhatsApp, especialmente para fornecedores como Vereda da Serra.</p>`, async () => {}, 'Fechar');
    const form = dialog.querySelector('form');
    const area = dialog.querySelector('#shareTextArea');
    const actions = dialog.querySelector('.dialog-actions');
    const copyBtn = document.createElement('button'); copyBtn.type = 'button'; copyBtn.className = 'secondary-btn'; copyBtn.textContent = 'Copiar texto';
    copyBtn.addEventListener('click', async () => { area.select(); try { await navigator.clipboard.writeText(area.value); toast('Texto copiado para a área de transferência.'); } catch { toast('Copie o texto manualmente.', 'error'); } });
    actions.prepend(copyBtn);
    form.addEventListener('submit', (event) => { event.preventDefault(); dialog.close(); }, { once: true });
    const submit = form.querySelector('button[type="submit"]'); submit.type = 'button'; submit.addEventListener('click', () => dialog.close());
  }

  async function setStatus(id, status) {
    await api(`/api/purchases/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) });
    toast('Situação da compra atualizada.');
    await renderPurchases();
  }

  async function renderPurchases() {
    main.innerHTML = `<section class="page-heading catalog-page-heading"><div><div class="eyebrow">COMPRAS · ETAPA 5</div><h1>Compras dos fornecedores</h1><p>Registre as compras, acompanhe o recebimento e gere o texto-base do pedido para fornecedores como Buba, Vila e Vereda da Serra.</p></div><div class="heading-actions"><button class="primary-btn" id="newPurchaseBtn">＋ Nova compra</button></div></section>
      <div class="catalog-toolbar"><label class="search-field"><span>⌕</span><input id="purchasesSearch" type="search" placeholder="Buscar por número ou fornecedor"></label><select id="purchasesStatus"><option value="all">Todas as situações</option><option value="planned">Planejadas</option><option value="placed">Realizadas</option><option value="in_transit">Em transporte</option><option value="partially_received">Recebimento parcial</option><option value="received">Recebidas</option><option value="cancelled">Canceladas</option></select><select id="purchasesSort" aria-label="Ordenar compras"><option value="date_desc">Data: mais recente</option><option value="date_asc">Data: mais antiga</option><option value="supplier">Fornecedor: A–Z</option><option value="value_desc">Maior valor</option><option value="value_asc">Menor valor</option><option value="status">Situação</option></select><button class="secondary-btn" id="searchPurchasesBtn">Pesquisar</button></div>
      <section class="panel catalog-panel"><div class="panel-heading"><div><h2>Compras registradas</h2><p id="purchasesCount">Carregando compras...</p></div></div><div id="purchasesTable" class="table-wrap"><div class="empty-state"><strong>Carregando...</strong></div></div></section>
      <footer class="page-footer"><span>DE MINAS ERP</span><span>Compras, recebimentos e texto de pedido</span><span>Etapa 5 · Compras</span></footer>`;
    const load = async () => {
      const q = document.getElementById('purchasesSearch').value;
      const status = document.getElementById('purchasesStatus').value;
      const rows = sortPurchases(await api(`/api/purchases?status=${encodeURIComponent(status)}&q=${encodeURIComponent(q)}`), document.getElementById('purchasesSort').value);
      document.getElementById('purchasesCount').textContent = `${rows.length} compra(s) encontrada(s)`;
      document.getElementById('purchasesTable').innerHTML = rows.length ? `<table class="data-table"><thead><tr><th>Compra</th><th>Fornecedor</th><th>Data</th><th>Itens</th><th>Total estimado</th><th>Situação</th><th>Ações</th></tr></thead><tbody>${rows.map((row) => `<tr>
        <td><strong>${esc(row.purchase_number)}</strong></td><td>${esc(row.supplier_name)}</td><td>${esc(row.ordered_at)}</td><td>${row.item_count}</td><td>${money(row.total_estimated_cents)}</td><td><span class="status-pill ${statusClass(row.status)}">${esc(statusLabel(row.status))}</span></td>
        <td class="row-actions"><button class="table-action" data-action="view" data-id="${row.id}">Visualizar</button><button class="table-action" data-action="share" data-id="${row.id}">Texto</button>${['planned','placed','in_transit','partially_received'].includes(row.status) ? `<button class="table-action good" data-action="receipt" data-id="${row.id}">Receber</button>` : ''}${row.status === 'planned' ? `<button class="table-action" data-action="placed" data-id="${row.id}">Marcar realizada</button>` : ''}${row.status === 'placed' ? `<button class="table-action" data-action="transit" data-id="${row.id}">Em transporte</button>` : ''}${!['received','cancelled'].includes(row.status) ? `<button class="table-action danger" data-action="cancel" data-id="${row.id}">Cancelar</button>` : ''}</td>
      </tr>`).join('')}</tbody></table>` : `<div class="empty-state"><strong>Nenhuma compra encontrada</strong><p>Crie a primeira compra para os fornecedores Buba, Vila ou Vereda da Serra.</p></div>`;
    };
    document.getElementById('newPurchaseBtn').addEventListener('click', () => openPurchaseForm().catch((error) => toast(error.message, 'error')));
    document.getElementById('searchPurchasesBtn').addEventListener('click', () => load().catch((error) => toast(error.message, 'error')));
    document.getElementById('purchasesStatus').addEventListener('change', () => load().catch((error) => toast(error.message, 'error')));
    document.getElementById('purchasesSort').addEventListener('change', () => load().catch((error) => toast(error.message, 'error')));
    document.getElementById('purchasesSearch').addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); load().catch((error) => toast(error.message, 'error')); } });
    document.getElementById('purchasesTable').addEventListener('click', async (event) => {
      const button = event.target.closest('button[data-action]'); if (!button) return;
      const id = button.dataset.id;
      try {
        if (button.dataset.action === 'view') await openPurchaseDetails(id);
        else if (button.dataset.action === 'receipt') await openReceiptForm(id);
        else if (button.dataset.action === 'share') await openShareText(id);
        else if (button.dataset.action === 'placed') await setStatus(id, 'placed');
        else if (button.dataset.action === 'transit') await setStatus(id, 'in_transit');
        else if (button.dataset.action === 'cancel') {
          if (!confirm('Cancelar esta compra? O histórico será preservado.')) return;
          await setStatus(id, 'cancelled');
        }
      } catch (error) { toast(error.message, 'error'); }
    });
    try { await load(); } catch (error) { toast(error.message, 'error'); }
  }

  window.PurchasesUI = { render: renderPurchases };
})();
