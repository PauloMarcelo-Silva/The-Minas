(() => {
  const main = document.getElementById('mainContent');
  let currentSupplierId = null;

  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[char]));
  const money = (cents) => cents === null || cents === undefined ? '—' : new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(cents) / 100);
  const dateTime = (value) => value ? new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(value)) : '—';
  const unitLabel = (unit) => ({ piece: 'peça', kg: 'kg', g: 'g', unit: 'unidade', box: 'caixa' }[unit] || unit || '—');
  const activeLabel = (active) => Number(active) === 1 ? '<span class="status-pill active">Ativo</span>' : '<span class="status-pill inactive">Inativo</span>';

  async function api(url, options = {}) {
    const response = await fetch(url, {
      ...options,
      headers: { Accept: 'application/json', ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(options.headers || {}) }
    });
    let envelope;
    try { envelope = await response.json(); } catch { throw new Error('O servidor retornou uma resposta inválida.'); }
    if (!response.ok || !envelope.success) throw new Error(envelope.error?.message || `Falha na operação (${response.status}).`);
    return envelope.data;
  }

  function toast(message, type = 'success') {
    let el = document.getElementById('catalogToast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'catalogToast';
      el.className = 'catalog-toast';
      document.body.appendChild(el);
    }
    el.textContent = message;
    el.dataset.type = type;
    el.classList.add('visible');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => el.classList.remove('visible'), 3200);
  }

  function pageHeader(eyebrow, title, description, actionLabel, actionId) {
    return `<section class="page-heading catalog-page-heading"><div><div class="eyebrow">${esc(eyebrow)}</div><h1>${esc(title)}</h1><p>${esc(description)}</p></div><button class="primary-btn" type="button" id="${esc(actionId)}"><span aria-hidden="true">＋</span> ${esc(actionLabel)}</button></section>`;
  }

  function toolbar(searchPlaceholder, statusId = 'catalogStatus', sortOptions = []) {
    const sortHtml = sortOptions.length ? `<select id="catalogSort" aria-label="Ordenar registros">${sortOptions.map(item=>`<option value="${esc(item.value)}">${esc(item.label)}</option>`).join('')}</select>` : '';
    return `<form class="catalog-toolbar" id="catalogSearchForm"><label class="search-field"><span aria-hidden="true">⌕</span><input id="catalogSearch" type="search" placeholder="${esc(searchPlaceholder)}" autocomplete="off"></label><select id="${statusId}" aria-label="Filtrar situação"><option value="active">Ativos</option><option value="inactive">Inativos</option><option value="all">Todos</option></select>${sortHtml}<button class="secondary-btn" type="submit">Pesquisar</button></form>`;
  }

  function sortCatalogRows(rows, mode, type) {
    const compareText=(a,b,key)=>String(a[key]??'').localeCompare(String(b[key]??''),'pt-BR',{sensitivity:'base'});
    const compareNum=(a,b,key)=>Number(a[key]??0)-Number(b[key]??0);
    return [...rows].sort((a,b)=>{
      if(mode==='name_desc') return compareText(b,a,'name');
      if(mode==='created_desc') return compareText(b,a,'created_at');
      if(mode==='created_asc') return compareText(a,b,'created_at');
      if(type==='customers'&&mode==='city') return compareText(a,b,'city')||compareText(a,b,'name');
      if(type==='suppliers'&&mode==='products_desc') return compareNum(b,a,'active_product_count')||compareText(a,b,'name');
      if(type==='products'&&mode==='code') return compareText(a,b,'code')||compareText(a,b,'name');
      if(type==='products'&&mode==='cost_desc') return compareNum(b,a,'standard_cost_cents');
      if(type==='products'&&mode==='cost_asc') return compareNum(a,b,'standard_cost_cents');
      if(type==='products'&&mode==='price_desc') return compareNum(b,a,'sale_price_piece_cents')||compareNum(b,a,'sale_price_kg_cents');
      if(type==='products'&&mode==='suppliers_desc') return compareNum(b,a,'supplier_count')||compareText(a,b,'name');
      return compareText(a,b,'name');
    });
  }

  function openDialog(title, body, onSubmit, submitLabel = 'Salvar') {
    const existing = document.getElementById('catalogDialog');
    if (existing) existing.remove();
    const dialog = document.createElement('dialog');
    dialog.id = 'catalogDialog';
    dialog.className = 'catalog-dialog';
    dialog.innerHTML = `<form id="catalogDialogForm" class="dialog-form"><div class="dialog-heading"><div><div class="eyebrow">DE MINAS ERP</div><h2>${esc(title)}</h2></div><button type="button" class="icon-btn" data-close-dialog aria-label="Fechar">×</button></div><div class="dialog-body">${body}</div><div class="dialog-actions"><button type="button" class="secondary-btn" data-close-dialog>Cancelar</button><button type="submit" class="primary-btn">${esc(submitLabel)}</button></div></form>`;
    document.body.appendChild(dialog);
    dialog.querySelectorAll('[data-close-dialog]').forEach((button) => button.addEventListener('click', () => dialog.close()));
    dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });
    const saleMode = dialog.querySelector('[name="sale_mode"]');
    const saleUnit = dialog.querySelector('[name="sale_unit"]');
    const piecePrice = dialog.querySelector('[name="sale_price_piece"]');
    const kgPrice = dialog.querySelector('[name="sale_price_kg"]');
    if (saleMode && saleUnit) {
      const syncSaleFields = () => {
        if (saleMode.value === 'piece') { saleUnit.value = 'piece'; kgPrice.value = ''; kgPrice.disabled = true; piecePrice.disabled = false; }
        else if (saleMode.value === 'kg') { saleUnit.value = 'kg'; piecePrice.value = ''; piecePrice.disabled = true; kgPrice.disabled = false; }
        else { piecePrice.disabled = false; kgPrice.disabled = false; }
      };
      saleMode.addEventListener('change', syncSaleFields);
      syncSaleFields();
    }
    dialog.querySelector('form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      if (!form.reportValidity()) return;
      const submit = form.querySelector('button[type="submit"]');
      submit.disabled = true;
      submit.textContent = 'Salvando...';
      try {
        await onSubmit(new FormData(form), form);
        dialog.close();
      } catch (error) {
        toast(error.message, 'error');
        submit.disabled = false;
        submit.textContent = submitLabel;
      }
    });
    dialog.showModal();
  }

  function field(label, name, value = '', options = {}) {
    const { type = 'text', required = false, placeholder = '', full = false, min = '', step = '', maxlength = 255 } = options;
    return `<label class="form-field ${full ? 'full' : ''}"><span>${esc(label)}${required ? ' *' : ''}</span><input name="${esc(name)}" type="${esc(type)}" value="${esc(value)}" ${required ? 'required' : ''} maxlength="${maxlength}" ${placeholder ? `placeholder="${esc(placeholder)}"` : ''} ${min !== '' ? `min="${min}"` : ''} ${step !== '' ? `step="${step}"` : ''}></label>`;
  }

  function selectField(label, name, value, options, full = false) {
    return `<label class="form-field ${full ? 'full' : ''}"><span>${esc(label)}</span><select name="${esc(name)}">${options.map((item) => `<option value="${esc(item.value)}" ${item.value === value ? 'selected' : ''}>${esc(item.label)}</option>`).join('')}</select></label>`;
  }

  function customerForm(customer = {}) {
    return `<div class="form-grid">
      ${field('Nome', 'name', customer.name || '', { required: true, full: true, maxlength: 160 })}
      ${field('Telefone', 'phone', customer.phone || '', { maxlength: 30 })}
      ${field('WhatsApp', 'whatsapp', customer.whatsapp || '', { maxlength: 30 })}
      ${field('Endereço', 'address', customer.address || '', { full: true, maxlength: 240 })}
      ${field('Cidade', 'city', customer.city || '', { maxlength: 120 })}
      ${field('Estado (UF)', 'state', customer.state || '', { maxlength: 2, placeholder: 'PB' })}
      <label class="form-field full"><span>Observações</span><textarea name="notes" rows="3" maxlength="2000">${esc(customer.notes || '')}</textarea></label>
    </div>`;
  }

  function supplierForm(supplier = {}) {
    return `<div class="form-grid">
      ${field('Nome do fornecedor', 'name', supplier.name || '', { required: true, full: true, maxlength: 160 })}
      ${field('Pessoa de contato', 'contact_name', supplier.contact_name || '', { maxlength: 160 })}
      ${field('Telefone', 'phone', supplier.phone || '', { maxlength: 30 })}
      ${field('WhatsApp', 'whatsapp', supplier.whatsapp || '', { maxlength: 30 })}
      ${field('E-mail', 'email', supplier.email || '', { type: 'email', maxlength: 160 })}
      ${field('Endereço', 'address', supplier.address || '', { full: true, maxlength: 240 })}
      ${field('Cidade', 'city', supplier.city || '', { maxlength: 120 })}
      ${field('Estado (UF)', 'state', supplier.state || '', { maxlength: 2, placeholder: 'MG' })}
      <label class="form-field full"><span>Observações</span><textarea name="notes" rows="3" maxlength="2000">${esc(supplier.notes || '')}</textarea></label>
    </div>`;
  }

  function productForm(product = {}) {
    const weightKg = product.default_weight_grams ? (Number(product.default_weight_grams) / 1000).toFixed(3) : '';
    const standardCost = product.standard_cost_cents !== null && product.standard_cost_cents !== undefined ? (Number(product.standard_cost_cents) / 100).toFixed(2) : '';
    const piecePriceCents = product.current_prices?.piece ?? product.sale_price_piece_cents ?? (product.sale_unit === 'piece' ? product.default_sale_price_cents : null);
    const kgPriceCents = product.current_prices?.kg ?? product.sale_price_kg_cents ?? (product.sale_unit === 'kg' ? product.default_sale_price_cents : null);
    const salePiece = piecePriceCents !== null && piecePriceCents !== undefined ? (Number(piecePriceCents) / 100).toFixed(2) : '';
    const saleKg = kgPriceCents !== null && kgPriceCents !== undefined ? (Number(kgPriceCents) / 100).toFixed(2) : '';
    const unitOptions = [{ value: 'piece', label: 'Peça' }, { value: 'kg', label: 'Quilograma (kg)' }, { value: 'unit', label: 'Unidade' }, { value: 'box', label: 'Caixa' }, { value: 'g', label: 'Grama (g)' }];
    return `<div class="form-grid">
      ${field('Código (opcional)', 'code', product.code || '', { maxlength: 60 })}
      ${field('Nome do produto', 'name', product.name || '', { required: true, maxlength: 160 })}
      ${selectField('Unidade de compra', 'purchase_unit', product.purchase_unit || 'piece', unitOptions)}
      ${selectField('Unidade de estoque', 'stock_unit', product.stock_unit || 'piece', unitOptions)}
      ${selectField('Unidade padrão de venda', 'sale_unit', product.sale_unit || 'piece', [{ value: 'piece', label: 'Peça' }, { value: 'kg', label: 'Quilograma (kg)' }])}
      ${selectField('Modalidade de venda', 'sale_mode', product.sale_mode || 'piece', [{ value: 'piece', label: 'Somente peça' }, { value: 'kg', label: 'Somente kg' }, { value: 'both', label: 'Peça e kg' }])}
      ${selectField('Base de custo', 'cost_basis', product.cost_basis || 'piece', [{ value: 'piece', label: 'Por peça' }, { value: 'kg', label: 'Por kg' }])}
      ${field('Peso padrão por peça (kg)', 'default_weight_kg', weightKg, { type: 'number', min: '0.001', step: '0.001', placeholder: 'Ex.: 1,250' })}
      ${field('Custo padrão (R$)', 'standard_cost', standardCost, { type: 'number', min: '0', step: '0.01', placeholder: '0,00' })}
      ${field('Preço de venda por peça (R$)', 'sale_price_piece', salePiece, { type: 'number', min: '0', step: '0.01', placeholder: '0,00' })}
      ${field('Preço de venda por kg (R$)', 'sale_price_kg', saleKg, { type: 'number', min: '0', step: '0.01', placeholder: '0,00' })}
      ${field('Estoque mínimo (peças)', 'minimum_stock_pieces', Number(product.minimum_stock_pieces || 0) > 0 ? product.minimum_stock_pieces : '', { type: 'number', min: '0', step: '1', placeholder: 'Não configurado' })}
      ${field('Estoque mínimo (kg)', 'minimum_stock_kg', product.minimum_stock_grams ? (Number(product.minimum_stock_grams) / 1000).toFixed(3) : '', { type: 'number', min: '0', step: '0.001', placeholder: 'Não configurado' })}
      <label class="check-field full"><input type="hidden" name="tracks_inventory" value="0"><input type="checkbox" name="tracks_inventory" value="1" ${product.tracks_inventory === 0 || product.tracks_inventory === '0' ? '' : 'checked'}> Controlar estoque deste produto</label>
      <label class="form-field full"><span>Observações</span><textarea name="notes" rows="3" maxlength="2000">${esc(product.notes || '')}</textarea></label>
    </div><p class="form-hint">Desmarque o controle de estoque para produtos genéricos ou vendas históricas, como Diversos. Esses produtos não entram em compras, reservas ou consolidação de reposição. Preços e custos são opcionais; alterações de preços ficam no histórico.</p>`;
  }

  function formObject(formData) {
    const result = Object.fromEntries(formData.entries());
    for (const key of Object.keys(result)) if (typeof result[key] === 'string') result[key] = result[key].trim();
    return result;
  }

  async function renderCustomers() {
    main.innerHTML = `${pageHeader('CADASTROS', 'Clientes', 'Cadastre e mantenha os dados comerciais dos clientes.', 'Novo cliente', 'newCustomerBtn')}
      ${toolbar('Buscar por nome, telefone ou cidade','catalogStatus',[{value:'name_asc',label:'Nome: A–Z'},{value:'name_desc',label:'Nome: Z–A'},{value:'created_desc',label:'Cadastro: recente'},{value:'created_asc',label:'Cadastro: antigo'},{value:'city',label:'Cidade: A–Z'}])}
      <section class="panel catalog-panel"><div class="panel-heading"><div><h2>Clientes cadastrados</h2><p id="catalogCount">Carregando registros...</p></div></div><div id="customersTable" class="table-wrap"><div class="empty-state"><strong>Carregando clientes...</strong></div></div></section>
      <footer class="page-footer"><span>DE MINAS ERP</span><span>Cadastros persistidos no SQLite</span><span>Etapa 3 · Clientes</span></footer>`;
    const load = async () => {
      const q = document.getElementById('catalogSearch').value;
      const status = document.getElementById('catalogStatus').value;
      const rows = sortCatalogRows(await api(`/api/customers?status=${encodeURIComponent(status)}&q=${encodeURIComponent(q)}`), document.getElementById('catalogSort').value, 'customers');
      document.getElementById('catalogCount').textContent = `${rows.length} cliente(s) encontrado(s)`;
      document.getElementById('customersTable').innerHTML = rows.length ? `<table class="data-table"><thead><tr><th>Cliente</th><th>Contato</th><th>Localização</th><th>Situação</th><th class="actions-col">Ações</th></tr></thead><tbody>${rows.map((row) => `<tr>
        <td><strong>${esc(row.name)}</strong><small class="table-sub">Cadastro #${row.id}</small></td>
        <td>${esc(row.phone || '—')}<small class="table-sub">WhatsApp: ${esc(row.whatsapp || '—')}</small></td>
        <td>${esc([row.city, row.state].filter(Boolean).join(' / ') || '—')}</td><td>${activeLabel(row.is_active)}</td>
        <td class="row-actions"><button class="table-action" data-action="edit-customer" data-id="${row.id}">Editar</button><button class="table-action" data-action="customer-orders" data-id="${row.id}">Pedidos</button><button class="table-action" data-action="history-customer" data-id="${row.id}">Histórico</button><button class="table-action ${row.is_active ? 'danger' : 'good'}" data-action="toggle-customer" data-id="${row.id}" data-active="${row.is_active ? 0 : 1}">${row.is_active ? 'Desativar' : 'Reativar'}</button></td>
      </tr>`).join('')}</tbody></table>` : `<div class="empty-state"><strong>Nenhum cliente encontrado</strong><p>Altere o filtro ou cadastre um novo cliente.</p></div>`;
    };
    document.getElementById('newCustomerBtn').addEventListener('click', () => openDialog('Novo cliente', customerForm(), async (data) => {
      await api('/api/customers', { method: 'POST', body: JSON.stringify(formObject(data)) });
      toast('Cliente cadastrado com sucesso.'); await load();
    }));
    document.getElementById('catalogSearchForm').addEventListener('submit', async (e) => { e.preventDefault(); try { await load(); } catch (err) { toast(err.message, 'error'); } });
    document.getElementById('catalogStatus').addEventListener('change', async () => { try { await load(); } catch (err) { toast(err.message, 'error'); } });
    document.getElementById('catalogSort').addEventListener('change', async () => { try { await load(); } catch (err) { toast(err.message, 'error'); } });
    document.getElementById('customersTable').addEventListener('click', async (e) => {
      const button = e.target.closest('button[data-action]'); if (!button) return;
      const id = button.dataset.id;
      try {
        if (button.dataset.action === 'edit-customer') {
          const row = await api(`/api/customers/${id}`);
          openDialog('Editar cliente', customerForm(row), async (data) => { await api(`/api/customers/${id}`, { method: 'PUT', body: JSON.stringify(formObject(data)) }); toast('Cliente atualizado.'); await load(); });
        } else if (button.dataset.action === 'toggle-customer') {
          const active = button.dataset.active === '1';
          if (!confirm(active ? 'Reativar este cliente?' : 'Desativar este cliente? O histórico será preservado.')) return;
          await api(`/api/customers/${id}/status`, { method: 'PATCH', body: JSON.stringify({ active }) }); toast(active ? 'Cliente reativado.' : 'Cliente desativado.'); await load();
        } else if (button.dataset.action === 'customer-orders') {
          const orders = await api(`/api/customers/${id}/orders`);
          const rows = orders.length ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>Pedido</th><th>Previsão de entrega</th><th>Itens</th><th>Estimativa</th><th>Situação</th></tr></thead><tbody>${orders.map((order) => `<tr><td><strong>${esc(order.order_number)}</strong></td><td>${esc(order.expected_delivery_date || order.ordered_at)}</td><td>${order.item_count}</td><td>${money(order.estimated_total_cents)}</td><td>${esc(({draft:'Rascunho',confirmed:'Confirmado',cancelled:'Cancelado',partially_delivered:'Parcialmente entregue',delivered:'Entregue'}[order.status] || order.status))}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty-state"><strong>Nenhum pedido registrado para este cliente.</strong></div>';
          openDialog(`Pedidos do cliente #${id}`, rows, async () => {}, 'Fechar');
          const form = document.getElementById('catalogDialogForm'); form.addEventListener('submit', (event) => { event.preventDefault(); document.getElementById('catalogDialog').close(); }, { once: true });
          const submit = form.querySelector('button[type="submit"]'); submit.type = 'button'; submit.addEventListener('click', () => document.getElementById('catalogDialog').close());
        } else if (button.dataset.action === 'history-customer') {
          const history = await api(`/api/audit/customer/${id}`);
          openHistoryDialog(`Histórico do cliente #${id}`, history);
        }
      } catch (err) { toast(err.message, 'error'); }
    });
    try { await load(); } catch (err) { toast(err.message, 'error'); }
  }

  async function renderSuppliers() {
    currentSupplierId = null;
    main.innerHTML = `${pageHeader('CADASTROS', 'Fornecedores', 'Gerencie seus parceiros e os produtos oferecidos por cada um.', 'Novo fornecedor', 'newSupplierBtn')}
      ${toolbar('Buscar fornecedor, contato ou cidade','catalogStatus',[{value:'name_asc',label:'Nome: A–Z'},{value:'name_desc',label:'Nome: Z–A'},{value:'products_desc',label:'Mais produtos vinculados'},{value:'created_desc',label:'Cadastro: recente'}])}
      <section class="panel catalog-panel"><div class="panel-heading"><div><h2>Fornecedores</h2><p id="catalogCount">Carregando registros...</p></div></div><div id="suppliersTable" class="table-wrap"><div class="empty-state"><strong>Carregando fornecedores...</strong></div></div></section>
      <footer class="page-footer"><span>DE MINAS ERP</span><span>Catálogo independente por fornecedor</span><span>Etapa 3 · Fornecedores</span></footer>`;
    const load = async () => {
      const q = document.getElementById('catalogSearch').value;
      const status = document.getElementById('catalogStatus').value;
      const rows = sortCatalogRows(await api(`/api/suppliers?status=${encodeURIComponent(status)}&q=${encodeURIComponent(q)}`), document.getElementById('catalogSort').value, 'suppliers');
      document.getElementById('catalogCount').textContent = `${rows.length} fornecedor(es) encontrado(s)`;
      document.getElementById('suppliersTable').innerHTML = rows.length ? `<table class="data-table"><thead><tr><th>Fornecedor</th><th>Contato</th><th>Produtos ativos</th><th>Situação</th><th class="actions-col">Ações</th></tr></thead><tbody>${rows.map((row) => `<tr>
        <td><strong>${esc(row.name)}</strong><small class="table-sub">Cadastro #${row.id}</small></td><td>${esc(row.contact_name || row.phone || '—')}<small class="table-sub">${esc(row.email || row.whatsapp || '')}</small></td>
        <td><strong>${row.active_product_count}</strong><small class="table-sub">produto(s) vinculado(s)</small></td><td>${activeLabel(row.is_active)}</td>
        <td class="row-actions"><button class="table-action primary-link" data-action="supplier-products" data-id="${row.id}">Gerenciar produtos</button><button class="table-action" data-action="edit-supplier" data-id="${row.id}">Editar</button><button class="table-action ${row.is_active ? 'danger' : 'good'}" data-action="toggle-supplier" data-id="${row.id}" data-active="${row.is_active ? 0 : 1}">${row.is_active ? 'Desativar' : 'Reativar'}</button></td>
      </tr>`).join('')}</tbody></table>` : `<div class="empty-state"><strong>Nenhum fornecedor encontrado</strong><p>Cadastre Buba, Vila, Vereda da Serra ou outro fornecedor.</p></div>`;
    };
    document.getElementById('newSupplierBtn').addEventListener('click', () => openDialog('Novo fornecedor', supplierForm(), async (data) => {
      await api('/api/suppliers', { method: 'POST', body: JSON.stringify(formObject(data)) }); toast('Fornecedor cadastrado com sucesso.'); await load();
    }));
    document.getElementById('catalogSearchForm').addEventListener('submit', async (e) => { e.preventDefault(); try { await load(); } catch (err) { toast(err.message, 'error'); } });
    document.getElementById('catalogStatus').addEventListener('change', async () => { try { await load(); } catch (err) { toast(err.message, 'error'); } });
    document.getElementById('catalogSort').addEventListener('change', async () => { try { await load(); } catch (err) { toast(err.message, 'error'); } });
    document.getElementById('suppliersTable').addEventListener('click', async (e) => {
      const button = e.target.closest('button[data-action]'); if (!button) return;
      const id = button.dataset.id;
      try {
        if (button.dataset.action === 'supplier-products') { await renderSupplierProducts(id); }
        else if (button.dataset.action === 'edit-supplier') {
          const row = await api(`/api/suppliers/${id}`);
          openDialog('Editar fornecedor', supplierForm(row), async (data) => { await api(`/api/suppliers/${id}`, { method: 'PUT', body: JSON.stringify(formObject(data)) }); toast('Fornecedor atualizado.'); await load(); });
        } else if (button.dataset.action === 'toggle-supplier') {
          const active = button.dataset.active === '1';
          if (!confirm(active ? 'Reativar este fornecedor?' : 'Desativar este fornecedor? Os vínculos e históricos serão preservados.')) return;
          await api(`/api/suppliers/${id}/status`, { method: 'PATCH', body: JSON.stringify({ active }) }); toast(active ? 'Fornecedor reativado.' : 'Fornecedor desativado.'); await load();
        }
      } catch (err) { toast(err.message, 'error'); }
    });
    try { await load(); } catch (err) { toast(err.message, 'error'); }
  }

  async function renderSupplierProducts(supplierId) {
    currentSupplierId = Number(supplierId);
    const supplier = await api(`/api/suppliers/${supplierId}`);
    main.innerHTML = `<section class="page-heading catalog-page-heading"><div><div class="eyebrow">CATÁLOGO DO FORNECEDOR</div><h1>${esc(supplier.name)} <span>/ Produtos</span></h1><p>Adicione ou retire produtos deste fornecedor sem apagar o cadastro geral nem o histórico.</p></div><div class="heading-actions"><button class="secondary-btn" id="backSuppliersBtn">← Fornecedores</button><button class="primary-btn" id="newLinkedProductBtn">＋ Novo produto</button></div></section>
      <div class="supplier-detail-strip"><div><span class="supplier-detail-label">Fornecedor</span><strong>${esc(supplier.name)}</strong></div><div><span class="supplier-detail-label">Situação</span>${activeLabel(supplier.is_active)}</div><div><span class="supplier-detail-label">Cadastro</span><strong>#${supplier.id}</strong></div></div>
      ${toolbar('Buscar produto por nome ou código')}
      <section class="panel catalog-panel"><div class="panel-heading"><div><h2>Produtos vinculados</h2><p id="catalogCount">Carregando produtos...</p></div><button class="secondary-btn" id="linkExistingBtn">Vincular produto existente</button></div><div id="supplierProductsTable" class="table-wrap"><div class="empty-state"><strong>Carregando produtos...</strong></div></div></section>
      <footer class="page-footer"><span>DE MINAS ERP</span><span>Desativar vínculo não exclui o produto</span><span>Etapa 3 · Catálogo</span></footer>`;
    const load = async () => {
      const q = document.getElementById('catalogSearch').value;
      const status = document.getElementById('catalogStatus').value;
      const rows = await api(`/api/suppliers/${supplierId}/products?status=${encodeURIComponent(status)}&q=${encodeURIComponent(q)}`);
      document.getElementById('catalogCount').textContent = `${rows.length} produto(s) encontrado(s)`;
      document.getElementById('supplierProductsTable').innerHTML = rows.length ? `<table class="data-table"><thead><tr><th>Produto</th><th>Código no fornecedor</th><th>Unidade</th><th>Custo neste fornecedor</th><th>Preços de venda</th><th>Situação</th><th>Ações</th></tr></thead><tbody>${rows.map((row) => `<tr>
        <td><strong>${esc(row.name)}</strong><small class="table-sub">Cadastro global #${row.id}${row.is_preferred ? ' · Preferencial' : ''}</small></td><td>${esc(row.supplier_product_code || '—')}</td><td>${esc(unitLabel(row.sale_unit))}</td><td>${money(row.standard_cost_cents)}</td><td>${money(row.sale_price_piece_cents)} / peça<small class="table-sub">${money(row.sale_price_kg_cents)} / kg</small></td><td>${Number(row.product_is_active) === 1 ? activeLabel(row.supplier_link_active) : '<span class="status-pill inactive">Produto inativo</span>'}</td>
        <td class="row-actions"><button class="table-action" data-action="edit-link" data-id="${row.id}" data-code="${esc(row.supplier_product_code || '')}" data-name="${esc(row.supplier_product_name || '')}" data-cost="${row.supplier_cost_cents === null ? '' : (Number(row.supplier_cost_cents)/100).toFixed(2)}" data-cost-unit="${esc(row.supplier_cost_unit || 'piece')}" data-preferred="${row.is_preferred}">Editar vínculo</button><button class="table-action" data-action="link-history" data-id="${row.id}">Histórico</button><button class="table-action ${row.supplier_link_active ? 'danger' : 'good'}" data-action="toggle-link" data-id="${row.id}" data-active="${row.supplier_link_active ? 0 : 1}">${row.supplier_link_active ? 'Remover' : 'Reativar'}</button></td>
      </tr>`).join('')}</tbody></table>` : `<div class="empty-state"><strong>Nenhum produto ${status === 'inactive' ? 'inativo' : 'vinculado'} encontrado</strong><p>Use “Vincular produto existente” ou “Novo produto” para montar o catálogo deste fornecedor.</p></div>`;
    };
    document.getElementById('backSuppliersBtn').addEventListener('click', renderSuppliers);
    document.getElementById('catalogSearchForm').addEventListener('submit', async (e) => { e.preventDefault(); try { await load(); } catch (err) { toast(err.message, 'error'); } });
    document.getElementById('catalogStatus').addEventListener('change', async () => { try { await load(); } catch (err) { toast(err.message, 'error'); } });
    document.getElementById('linkExistingBtn').addEventListener('click', async () => {
      try {
        const [products, linked] = await Promise.all([api('/api/products?status=active'), api(`/api/suppliers/${supplierId}/products?status=all`)]);
        const linkedIds = new Set(linked.map((item) => item.id));
        const available = products.filter((item) => !linkedIds.has(item.id));
        if (!available.length) { toast('Não há produtos ativos disponíveis para vincular. Cadastre um novo produto se necessário.', 'error'); return; }
        openDialog('Vincular produto existente', `<div class="form-grid">${selectField('Produto já cadastrado', 'productId', '', available.map((item) => ({ value: String(item.id), label: `${item.name}${item.code ? ` · ${item.code}` : ''}` })), true)}${field('Código no fornecedor (opcional)', 'supplier_product_code', '')}${field('Nome usado pelo fornecedor (opcional)', 'supplier_product_name', '')}${field('Custo praticado por este fornecedor (R$)', 'supplier_cost', '', { type: 'number', min: '0', step: '0.01', placeholder: 'Deixe vazio se não souber' })}${selectField('Unidade do custo', 'supplier_cost_unit', 'piece', [{ value: 'piece', label: 'Por peça' }, { value: 'kg', label: 'Por kg' }])}<label class="check-field full"><input type="checkbox" name="is_preferred" value="1"> Marcar como fornecedor preferencial deste produto</label></div><p class="form-hint">O custo e o código informados pertencem somente a este vínculo com o fornecedor. O custo geral do produto não será alterado.</p>`, async (data) => {
          const values = formObject(data); values.productId = Number(values.productId); values.is_preferred = data.get('is_preferred') === '1';
          await api(`/api/suppliers/${supplierId}/products`, { method: 'POST', body: JSON.stringify(values) }); toast('Produto vinculado ao fornecedor.'); await load();
        });
      } catch (err) { toast(err.message, 'error'); }
    });
    document.getElementById('newLinkedProductBtn').addEventListener('click', () => openDialog('Novo produto e vínculo', `${productForm()}<hr><h3 class="history-section-title">Dados específicos deste fornecedor</h3><div class="form-grid">${field('Código no fornecedor (opcional)', 'supplier_product_code', '')}${field('Custo praticado (R$)', 'supplier_cost', '', { type: 'number', min: '0', step: '0.01' })}${selectField('Unidade do custo', 'supplier_cost_unit', 'piece', [{ value: 'piece', label: 'Por peça' }, { value: 'kg', label: 'Por kg' }])}<label class="check-field full"><input type="checkbox" name="is_preferred" value="1"> Fornecedor preferencial deste produto</label></div>`, async (data) => {
      const values = formObject(data);
      const supplierFields = { supplier_product_code: values.supplier_product_code, supplier_cost: values.supplier_cost, supplier_cost_unit: values.supplier_cost_unit, is_preferred: data.get('is_preferred') === '1' };
      delete values.supplier_product_code; delete values.supplier_cost; delete values.supplier_cost_unit; delete values.is_preferred;
      await api(`/api/suppliers/${supplierId}/products`, { method: 'POST', body: JSON.stringify({ ...supplierFields, newProduct: values }) }); toast('Produto criado e vinculado ao fornecedor.'); await load();
    }, 'Criar e vincular'));
    document.getElementById('supplierProductsTable').addEventListener('click', async (e) => {
      const button = e.target.closest('button[data-action]'); if (!button) return;
      const productId = button.dataset.id;
      try {
        if (button.dataset.action === 'toggle-link') {
          const active = button.dataset.active === '1';
          if (!confirm(active ? 'Reativar o vínculo deste produto?' : 'Remover este produto do catálogo ativo do fornecedor? O produto geral e o histórico serão preservados.')) return;
          await api(`/api/suppliers/${supplierId}/products/${productId}/status`, { method: 'PATCH', body: JSON.stringify({ active }) }); toast(active ? 'Vínculo reativado.' : 'Produto removido deste fornecedor.'); await load();
        } else if (button.dataset.action === 'edit-link') {
          openDialog('Editar vínculo do fornecedor', `<div class="form-grid">${field('Código no fornecedor', 'supplier_product_code', button.dataset.code)}${field('Nome no fornecedor', 'supplier_product_name', button.dataset.name)}${field('Custo praticado (R$)', 'supplier_cost', button.dataset.cost, { type: 'number', min: '0', step: '0.01', placeholder: 'Não informado' })}${selectField('Unidade do custo', 'supplier_cost_unit', button.dataset.costUnit || 'piece', [{ value: 'piece', label: 'Por peça' }, { value: 'kg', label: 'Por kg' }])}<label class="check-field full"><input type="checkbox" name="is_preferred" value="1" ${button.dataset.preferred === '1' ? 'checked' : ''}> Fornecedor preferencial deste produto</label></div><p class="form-hint">Alterações de código, custo e preferência ficam registradas no histórico deste vínculo.</p>`, async (data) => {
            const values = formObject(data); values.is_preferred = data.get('is_preferred') === '1';
            await api(`/api/suppliers/${supplierId}/products/${productId}`, { method: 'PUT', body: JSON.stringify(values) }); toast('Vínculo atualizado.'); await load();
          });
        } else if (button.dataset.action === 'link-history') {
          const history = await api(`/api/suppliers/${supplierId}/products/${productId}/history`);
          const auditHtml = history.audit.length ? history.audit.map((row) => {
            const before = row.before || {}; const after = row.after || {};
            const fields = ['supplier_product_code','supplier_product_name','supplier_cost_cents','supplier_cost_unit','is_preferred','is_active'];
            const labels = { supplier_product_code: 'Código do fornecedor', supplier_product_name: 'Nome no fornecedor', supplier_cost_cents: 'Custo', supplier_cost_unit: 'Unidade do custo', is_preferred: 'Preferencial', is_active: 'Vínculo ativo' };
            const changed = fields.filter((key) => (before[key] ?? null) !== (after[key] ?? null)).map((key) => {
              const fmt = (value) => key === 'supplier_cost_cents' && value !== null && value !== undefined ? money(Number(value)) : key === 'is_preferred' || key === 'is_active' ? (Number(value) === 1 ? 'Sim' : 'Não') : (value ?? '—');
              return `<p><strong>${esc(labels[key])}:</strong> ${esc(fmt(before[key]))} → ${esc(fmt(after[key]))}</p>`;
            }).join('');
            return `<article class="history-item"><strong>${esc(({create:'Vínculo criado',update:'Vínculo alterado',deactivate:'Vínculo removido',reactivate:'Vínculo reativado'}[row.action] || row.action))}</strong><small>${dateTime(row.created_at)} · ${esc(row.actor)}</small>${changed}${row.reason ? `<p>${esc(row.reason)}</p>` : ''}</article>`;
          }).join('') : '<p class="form-hint">Nenhum evento cadastrado.</p>';
          const costHtml = history.costs.length ? history.costs.map((row) => {
            const label = row.field_name === 'supplier_cost_cents' ? 'Custo específico' : 'Unidade do custo';
            const fmt = (value) => row.field_name === 'supplier_cost_cents' && value !== null ? money(Number(value)) : (value ?? '—');
            return `<article class="history-item"><strong>${esc(label)}: ${esc(fmt(row.new_value))}</strong><small>${dateTime(row.changed_at)} · anterior: ${esc(fmt(row.old_value))}</small><p>${esc(row.reason || '')}</p></article>`;
          }).join('') : '<p class="form-hint">Nenhuma alteração de custo registrada.</p>';
          openDialog('Histórico do vínculo com fornecedor', `<h3 class="history-section-title">Custos específicos</h3><div class="history-list">${costHtml}</div><h3 class="history-section-title">Vínculos e alterações</h3><div class="history-list">${auditHtml}</div>`, async () => {}, 'Fechar');
          const form = document.getElementById('catalogDialogForm'); form.addEventListener('submit', (event) => { event.preventDefault(); document.getElementById('catalogDialog').close(); }, { once: true });
          const submit = form.querySelector('button[type="submit"]'); submit.type = 'button'; submit.addEventListener('click', () => document.getElementById('catalogDialog').close());
        }
      } catch (err) { toast(err.message, 'error'); }
    });
    try { await load(); } catch (err) { toast(err.message, 'error'); }
  }

  async function renderProducts() {
    main.innerHTML = `${pageHeader('CADASTROS', 'Produtos', 'Mantenha o catálogo, unidades, custos e preços padrão dos produtos.', 'Novo produto', 'newProductBtn')}
      ${toolbar('Buscar por nome ou código','catalogStatus',[{value:'name_asc',label:'Nome: A–Z'},{value:'name_desc',label:'Nome: Z–A'},{value:'code',label:'Código'},{value:'cost_desc',label:'Maior custo padrão'},{value:'cost_asc',label:'Menor custo padrão'},{value:'price_desc',label:'Maior preço de venda'},{value:'suppliers_desc',label:'Mais fornecedores'}])}
      <section class="panel catalog-panel"><div class="panel-heading"><div><h2>Catálogo de produtos</h2><p id="catalogCount">Carregando registros...</p></div></div><div id="productsTable" class="table-wrap"><div class="empty-state"><strong>Carregando produtos...</strong></div></div></section>
      <footer class="page-footer"><span>DE MINAS ERP</span><span>Preço e custo padrão editáveis</span><span>Etapa 3 · Produtos</span></footer>`;
    const load = async () => {
      const q = document.getElementById('catalogSearch').value;
      const status = document.getElementById('catalogStatus').value;
      const rows = sortCatalogRows(await api(`/api/products?status=${encodeURIComponent(status)}&q=${encodeURIComponent(q)}`), document.getElementById('catalogSort').value, 'products');
      document.getElementById('catalogCount').textContent = `${rows.length} produto(s) encontrado(s)`;
      document.getElementById('productsTable').innerHTML = rows.length ? `<table class="data-table"><thead><tr><th>Produto</th><th>Unidade / modalidade</th><th>Custo padrão</th><th>Preços de venda</th><th>Fornecedores</th><th>Situação</th><th>Ações</th></tr></thead><tbody>${rows.map((row) => `<tr>
        <td><strong>${esc(row.name)}</strong><small class="table-sub">${esc(row.code || `Cadastro #${row.id}`)}${Number(row.tracks_inventory)===0?' · Sem controle de estoque':''}</small></td><td>${esc(unitLabel(row.sale_unit))}<small class="table-sub">${esc(row.sale_mode === 'both' ? 'Peça e kg' : row.sale_mode === 'kg' ? 'Somente kg' : 'Somente peça')}</small></td><td>${money(row.standard_cost_cents)}</td><td>${money(row.sale_price_piece_cents)} / peça<small class="table-sub">${money(row.sale_price_kg_cents)} / kg</small></td><td>${esc(row.supplier_names || 'Sem vínculo')}<small class="table-sub">${row.supplier_count} fornecedor(es)</small></td><td>${activeLabel(row.is_active)}</td>
        <td class="row-actions"><button class="table-action" data-action="edit-product" data-id="${row.id}">Editar</button><button class="table-action" data-action="product-history" data-id="${row.id}">Histórico</button><button class="table-action ${row.is_active ? 'danger' : 'good'}" data-action="toggle-product" data-id="${row.id}" data-active="${row.is_active ? 0 : 1}">${row.is_active ? 'Desativar' : 'Reativar'}</button></td>
      </tr>`).join('')}</tbody></table>` : `<div class="empty-state"><strong>Nenhum produto encontrado</strong><p>Cadastre um produto ou altere o filtro.</p></div>`;
    };
    document.getElementById('newProductBtn').addEventListener('click', () => openDialog('Novo produto', productForm(), async (data) => {
      await api('/api/products', { method: 'POST', body: JSON.stringify(formObject(data)) }); toast('Produto cadastrado com sucesso.'); await load();
    }));
    document.getElementById('catalogSearchForm').addEventListener('submit', async (e) => { e.preventDefault(); try { await load(); } catch (err) { toast(err.message, 'error'); } });
    document.getElementById('catalogStatus').addEventListener('change', async () => { try { await load(); } catch (err) { toast(err.message, 'error'); } });
    document.getElementById('catalogSort').addEventListener('change', async () => { try { await load(); } catch (err) { toast(err.message, 'error'); } });
    document.getElementById('productsTable').addEventListener('click', async (e) => {
      const button = e.target.closest('button[data-action]'); if (!button) return;
      const id = button.dataset.id;
      try {
        if (button.dataset.action === 'edit-product') {
          const row = await api(`/api/products/${id}`);
          openDialog('Editar produto', productForm(row), async (data) => { await api(`/api/products/${id}`, { method: 'PUT', body: JSON.stringify(formObject(data)) }); toast('Produto atualizado.'); await load(); });
        } else if (button.dataset.action === 'toggle-product') {
          const active = button.dataset.active === '1';
          if (!confirm(active ? 'Reativar este produto?' : 'Desativar este produto? O histórico será preservado.')) return;
          await api(`/api/products/${id}/status`, { method: 'PATCH', body: JSON.stringify({ active }) }); toast(active ? 'Produto reativado.' : 'Produto desativado.'); await load();
        } else if (button.dataset.action === 'product-history') {
          const [history, product] = await Promise.all([api(`/api/audit/product/${id}`), api(`/api/products/${id}`)]);
          openProductHistoryDialog(product, history);
        }
      } catch (err) { toast(err.message, 'error'); }
    });
    try { await load(); } catch (err) { toast(err.message, 'error'); }
  }

  function openProductHistoryDialog(product, rows) {
    const auditLabels = { create: 'Cadastro criado', update: 'Cadastro atualizado', deactivate: 'Desativado', reactivate: 'Reativado' };
    const auditHtml = rows.length ? rows.map((row) => `<article class="history-item"><div><strong>${esc(auditLabels[row.action] || row.action)}</strong><small>${dateTime(row.created_at)} · ${esc(row.actor)}</small></div></article>`).join('') : '<p class="form-hint">Nenhuma alteração cadastral registrada.</p>';
    const priceRows = product.price_change_history || [];
    const priceHtml = priceRows.length ? priceRows.map((row) => `<article class="history-item"><div><strong>${esc(row.field_name.replace('sale_price_', '').replace('_cents', '').toUpperCase())}: ${money(row.new_value === null ? null : Number(row.new_value))}</strong><small>${dateTime(row.changed_at)} · anterior: ${money(row.old_value === null ? null : Number(row.old_value))}</small></div>${row.reason ? `<p>${esc(row.reason)}</p>` : ''}</article>`).join('') : '<p class="form-hint">Nenhuma alteração de preço registrada.</p>';
    const validityHtml = product.price_history?.length ? product.price_history.map((row) => `<article class="history-item"><div><strong>${money(row.price_cents)} / ${esc(unitLabel(row.unit))}</strong><small>Vigência: ${esc(row.valid_from)} até ${esc(row.valid_until || 'atual')}</small></div></article>`).join('') : '<p class="form-hint">Nenhum preço vigente registrado.</p>';
    openDialog(`Histórico de ${product.name}`, `<h3 class="history-section-title">Alterações de preço</h3><div class="history-list">${priceHtml}</div><h3 class="history-section-title">Preços por vigência</h3><div class="history-list">${validityHtml}</div><h3 class="history-section-title">Alterações cadastrais</h3><div class="history-list">${auditHtml}</div>`, async () => {}, 'Fechar');
    const form = document.getElementById('catalogDialogForm');
    form.addEventListener('submit', (event) => { event.preventDefault(); document.getElementById('catalogDialog').close(); }, { once: true });
    const submit = form.querySelector('button[type="submit"]'); submit.type = 'button'; submit.addEventListener('click', () => document.getElementById('catalogDialog').close());
  }

  function openHistoryDialog(title, rows) {
    const actionLabels = { create: 'Cadastro criado', update: 'Cadastro atualizado', deactivate: 'Desativado', reactivate: 'Reativado' };
    const body = rows.length ? `<div class="history-list">${rows.map((row) => `<article class="history-item"><div><strong>${esc(actionLabels[row.action] || row.action)}</strong><small>${dateTime(row.created_at)} · ${esc(row.actor)}</small></div>${row.reason ? `<p>${esc(row.reason)}</p>` : ''}</article>`).join('')}</div>` : '<div class="empty-state"><strong>Nenhuma alteração registrada</strong></div>';
    openDialog(title, body, async () => {}, 'Fechar');
    const form = document.getElementById('catalogDialogForm');
    form.addEventListener('submit', (event) => { event.preventDefault(); document.getElementById('catalogDialog').close(); }, { once: true });
    const submit = form.querySelector('button[type="submit"]'); submit.type = 'button'; submit.addEventListener('click', () => document.getElementById('catalogDialog').close());
  }

  window.CatalogUI = {
    render(page) {
      if (page === 'clientes') return renderCustomers();
      if (page === 'fornecedores') return renderSuppliers();
      if (page === 'produtos') return renderProducts();
    }
  };
})();
