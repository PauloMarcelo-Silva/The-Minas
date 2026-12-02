const iconPaths = {
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="10" cy="7" r="4"/><path d="M20 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  cheese: '<path d="M4 10.5 20 5l-2 14H4z"/><path d="m4 10.5 16-5.5M9 11h.01M14 15h.01M7 17h.01"/><circle cx="13" cy="9" r="1"/>',
  clipboard: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4.5h6a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1ZM9 10h6M9 14h6M9 18h3"/>',
  'shopping-bag': '<path d="M5 8h14l1 13H4L5 8Z"/><path d="M9 8a3 3 0 0 1 6 0"/>',
  boxes: '<path d="m12 3 8 4-8 4-8-4 8-4Z"/><path d="m4 7 8 4 8-4M4 7v10l8 4 8-4V7M12 11v10"/>',
  truck: '<path d="M3 6h11v12H3zM14 10h4l3 3v5h-7z"/><circle cx="7.5" cy="19" r="1.5"/><circle cx="17.5" cy="19" r="1.5"/>',
  wallet: '<rect x="3" y="6" width="18" height="14" rx="2"/><path d="M3 9h18M16 14h2"/><path d="M6 6V4h12"/>',
  receipt: '<path d="M5 3h14v18l-3-2-4 2-4-2-3 2z"/><path d="M9 8h6M9 12h6M9 16h3"/>',
  chart: '<path d="M4 19V5M4 19h17"/><path d="m7 15 4-4 3 2 6-7"/><path d="M17 6h3v3"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="m19.4 15 .1.1 1.4 1.1-1.4 2.4-1.7-.6a8 8 0 0 1-1.7 1l-.3 1.8h-2.8l-.3-1.8a8 8 0 0 1-1.7-1l-1.7.6-1.4-2.4 1.4-1.1a7 7 0 0 1 0-2l-1.4-1.1 1.4-2.4 1.7.6a8 8 0 0 1 1.7-1l.3-1.8h2.8l.3 1.8a8 8 0 0 1 1.7 1l1.7-.6 1.4 2.4a7 7 0 0 1 0 2Z"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  trending: '<path d="m3 17 6-6 4 4 8-9"/><path d="M15 6h6v6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  package: '<path d="m12 3 8 4v10l-8 4-8-4V7z"/><path d="m4 7 8 4 8-4M12 11v10"/>',
  activity: '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>'
};

document.querySelectorAll('[data-icon]').forEach((element) => {
  const name = element.dataset.icon;
  if (iconPaths[name]) {
    element.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${iconPaths[name]}</svg>`;
  }
});

const pageDefinitions = {
  clientes: { title: 'Clientes', eyebrow: 'CADASTROS', description: 'Cadastro e histórico comercial dos clientes da De Minas.', phase: 'Disponível na Etapa 3', details: ['Dados cadastrais e contatos', 'Endereço e observações', 'Histórico de pedidos e compras', 'Situação cadastral'], purpose: 'O cadastro permitirá consultar os pedidos, as vendas e os saldos financeiros de cada cliente.' },
  produtos: { title: 'Produtos', eyebrow: 'CADASTROS', description: 'Catálogo de queijos e produtos comercializados pela empresa.', phase: 'Disponível na Etapa 3', details: ['Categorias e fornecedores', 'Unidades de compra, estoque e venda', 'Preço e custo por produto', 'Controle por peça e por quilograma', 'Catálogo individual de produtos por fornecedor'], purpose: 'Cada produto terá regras próprias de unidade, pesagem, custo, preço e estoque mínimo. Um produto poderá ser vinculado a vários fornecedores.' },
  pedidos: { title: 'Pedidos', eyebrow: 'OPERAÇÃO COMERCIAL', description: 'Registro dos pedidos recebidos dos clientes e consolidação da demanda.', phase: 'Disponível na Etapa 4', details: ['Pedidos individuais por cliente', 'Itens, quantidades e observações', 'Consolidação automática por produto', 'Planejamento de estoque adicional e compras'], purpose: 'A confirmação do pedido acionará a reserva automática do estoque disponível, sem efetuar baixa física.' },
  compras: { title: 'Compras', eyebrow: 'SUPRIMENTOS', description: 'Registro das aquisições realizadas junto aos fornecedores.', phase: 'Disponível na Etapa 5', details: ['Compras Buba e Vila registradas manualmente', 'Pedido organizado para Vereda da Serra', 'Prazos e contas a pagar', 'Recebimentos totais ou parciais'], purpose: 'A entrada no estoque ocorrerá somente após a conferência do recebimento da mercadoria.' },
  estoque: { title: 'Estoque', eyebrow: 'OPERAÇÃO', description: 'Controle físico e financeiro das mercadorias armazenadas.', phase: 'Disponível na Etapa 6', details: ['Controle de peças e peso', 'Pesagem individual ou por lote', 'Reservas e disponibilidade', 'Movimentações, custo médio e frete'], purpose: 'O histórico de movimentações será a fonte de verdade para reconstruir os saldos físicos e financeiros.' },
  vendas: { title: 'Vendas e entregas', eyebrow: 'DISTRIBUIÇÃO', description: 'Separação, entrega e faturamento dos pedidos dos clientes.', phase: 'Disponível na Etapa 7', details: ['Entregas integrais ou parciais', 'Uma venda por entrega confirmada', 'Preço e peso efetivamente entregues', 'Contas a receber vinculadas às vendas'], purpose: 'Cada entrega confirmada gerará sua própria venda e respectivo registro financeiro, mantendo vínculo com o pedido original.' },
  financeiro: { title: 'Financeiro', eyebrow: 'GESTÃO FINANCEIRA', description: 'Contas a pagar, contas a receber, fluxo de caixa e resultado econômico.', phase: 'Disponível na Etapa 8', details: ['Recebimentos integrais e parciais de clientes', 'Contas a pagar parceladas de fornecedores', 'Fluxo de caixa com entradas e saídas efetivas', 'Resultado econômico por competência', 'Contribuição por cliente após custos de viagem'], purpose: 'Cada recebimento ou pagamento é um lançamento independente, ligado à conta correspondente e refletido no fluxo de caixa sem duplicar o faturamento.' },
  despesas: { title: 'Despesas e viagens', eyebrow: 'GESTÃO OPERACIONAL', description: 'Registro dos gastos da empresa e dos custos das viagens de entrega.', phase: 'Disponível na Etapa 8', details: ['Categorias editáveis de despesas', 'Viagens e clientes atendidos', 'Vinculação de entregas confirmadas', 'Rateio manual, igual, por peso ou por valor de vendas'], purpose: 'O rateio permite atribuir os custos de distribuição aos clientes atendidos e analisar sua contribuição comercial.' },
  relatorios: { title: 'Relatórios', eyebrow: 'ANÁLISE', description: 'Consultas gerenciais por período, produto, cliente e fornecedor.', phase: 'Disponível na Etapa 9', details: ['Dashboard por mês e ano', 'Vendas, produtos, clientes e fornecedores', 'Despesas, caixa e estoque', 'Comparação de períodos e exportações CSV'], purpose: 'As análises utilizam os dados reais do SQLite. Os indicadores separam faturamento, custo das mercadorias, despesas por competência e movimentações efetivas de caixa.' },
  configuracoes: { title: 'Configurações', eyebrow: 'SISTEMA', description: 'Parâmetros operacionais e recursos administrativos do ERP.', phase: 'Infraestrutura iniciada na Etapa 2', details: ['Conexão e integridade do banco SQLite', 'Tarifa de frete por kg nas etapas funcionais', 'Backup e restauração em etapa posterior', 'Auditoria e parâmetros gerais'], purpose: 'Nesta etapa, as configurações são estruturais. Os parâmetros comerciais serão implementados nas etapas correspondentes.' }
};

const mainContent = document.getElementById('mainContent');
const dashboardMarkup = mainContent.innerHTML;
const breadcrumbCurrent = document.getElementById('breadcrumbCurrent');
const navButtons = [...document.querySelectorAll('.nav-item[data-page]')];

function setActiveNavigation(pageKey) {
  navButtons.forEach((button) => {
    const selected = button.dataset.page === pageKey;
    button.classList.toggle('active', selected);
    if (selected) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });
}

function renderDashboard() {
  mainContent.innerHTML = dashboardMarkup;
  document.querySelectorAll('#mainContent [data-icon]').forEach((element) => {
    const name = element.dataset.icon;
    if (iconPaths[name]) element.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${iconPaths[name]}</svg>`;
  });
  breadcrumbCurrent.textContent = 'Dashboard';
  setActiveNavigation('dashboard');
  updateCurrentDate();
  refreshSystemStatus();
}

function renderModule(pageKey) {
  if (pageKey === 'correcoes' && window.RecordManagementUI) {
    breadcrumbCurrent.textContent = 'Correções de registros';
    setActiveNavigation('correcoes');
    window.location.hash = 'correcoes';
    window.RecordManagementUI.render();
    document.getElementById('sidebar').classList.remove('open');
    return;
  }
  if (pageKey === 'financeiro' && window.FinanceUI) {
    breadcrumbCurrent.textContent = 'Financeiro';
    setActiveNavigation('financeiro');
    window.location.hash = 'financeiro';
    window.FinanceUI.render();
    document.getElementById('sidebar').classList.remove('open');
    return;
  }
  if (pageKey === 'despesas' && window.ExpensesTripsUI) {
    breadcrumbCurrent.textContent = 'Despesas e viagens';
    setActiveNavigation('despesas');
    window.location.hash = 'despesas';
    window.ExpensesTripsUI.render();
    document.getElementById('sidebar').classList.remove('open');
    return;
  }
  if (pageKey === 'vendas' && window.DeliveriesUI) {
    breadcrumbCurrent.textContent = 'Vendas e entregas';
    setActiveNavigation('vendas');
    window.location.hash = 'vendas';
    window.DeliveriesUI.render();
    document.getElementById('sidebar').classList.remove('open');
    return;
  }
  if (pageKey === 'pedidos' && window.OrdersUI) {
    breadcrumbCurrent.textContent = 'Pedidos';
    setActiveNavigation('pedidos');
    window.location.hash = 'pedidos';
    window.OrdersUI.render();
    document.getElementById('sidebar').classList.remove('open');
    return;
  }
  if (pageKey === 'estoque' && window.InventoryUI) {
    breadcrumbCurrent.textContent = 'Estoque';
    setActiveNavigation('estoque');
    window.location.hash = 'estoque';
    window.InventoryUI.render();
    document.getElementById('sidebar').classList.remove('open');
    return;
  }
  if (pageKey === 'relatorios' && window.ReportsUI) {
    breadcrumbCurrent.textContent = 'Relatórios';
    setActiveNavigation('relatorios');
    window.location.hash = 'relatorios';
    window.ReportsUI.render();
    document.getElementById('sidebar').classList.remove('open');
    return;
  }
  if (pageKey === 'compras' && window.PurchasesUI) {
    breadcrumbCurrent.textContent = 'Compras';
    setActiveNavigation('compras');
    window.location.hash = 'compras';
    window.PurchasesUI.render();
    document.getElementById('sidebar').classList.remove('open');
    return;
  }
  if (['clientes', 'produtos', 'fornecedores'].includes(pageKey) && window.CatalogUI) {
    const titles = { clientes: 'Clientes', produtos: 'Produtos', fornecedores: 'Fornecedores' };
    breadcrumbCurrent.textContent = titles[pageKey];
    setActiveNavigation(pageKey);
    window.location.hash = pageKey;
    window.CatalogUI.render(pageKey);
    document.getElementById('sidebar').classList.remove('open');
    return;
  }
  const page = pageDefinitions[pageKey];
  if (!page) {
    if (pageKey === 'dashboard') renderDashboard();
    return;
  }

  breadcrumbCurrent.textContent = page.title;
  setActiveNavigation(pageKey);
  mainContent.innerHTML = `
    <section class="module-view">
      <div class="module-hero">
        <div class="eyebrow">${page.eyebrow}</div>
        <h1>${page.title}</h1>
        <p>${page.description}</p>
      </div>
      <div class="module-content-grid">
        <article class="module-info-card">
          <h3>O que fará parte deste módulo</h3>
          <p>Funcionalidades previstas na especificação do De Minas ERP.</p>
          <ul class="module-list">${page.details.map((item) => `<li>${item}</li>`).join('')}</ul>
          <span class="module-status">${page.phase}</span>
        </article>
        <article class="module-info-card">
          <h3>Integração com o ERP</h3>
          <p>${page.purpose}</p>
          <div class="module-note">Esta tela ainda é estrutural. As operações comerciais serão implementadas nas etapas previstas, com persistência no SQLite.</div>
        </article>
      </div>
    </section>
    <footer class="page-footer"><span>De Minas ERP</span><span>Gestão simples, operação organizada.</span><span>De Minas ERP · Etapa 9.3</span></footer>
  `;
  window.location.hash = pageKey;
  mainContent.focus({ preventScroll: true });
  document.getElementById('sidebar').classList.remove('open');
}

async function refreshSystemStatus() {
  const dot = document.getElementById('serverStatusDot');
  const statusText = document.getElementById('serverStatusText');
  const noticeTitle = document.getElementById('systemNoticeTitle');
  const notice = document.getElementById('systemNotice');
  const dataStatus = document.getElementById('dashboardDataStatus');
  const sidebarStatus = document.getElementById('sidebarDbStatus');

  try {
    const [healthResponse, summaryResponse] = await Promise.all([
      fetch('/api/health', { headers: { Accept: 'application/json' } }),
      fetch('/api/dashboard/summary', { headers: { Accept: 'application/json' } })
    ]);
    if (!healthResponse.ok || !summaryResponse.ok) throw new Error('A API local retornou uma resposta inválida.');

    const health = await healthResponse.json();
    const summaryEnvelope = await summaryResponse.json();
    const summary = summaryEnvelope.data;

    if (!health.success || health.database !== 'connected') throw new Error('O banco SQLite não passou na verificação de integridade.');

    if (dot) dot.classList.remove('status-dot-error');
    if (statusText) statusText.textContent = 'Servidor e SQLite conectados';
    if (noticeTitle) noticeTitle.textContent = 'Infraestrutura conectada';
    if (notice) notice.textContent = `Servidor Express ativo. SQLite conectado, integridade ${health.diagnostics.integrity} e ${health.diagnostics.migrationsApplied} migrações aplicadas. Cadastros, pedidos, compras, estoque, entregas e vendas estão disponíveis.${summary?.indicators?.costsComplete===false?` Atenção: ${summary.indicators.costsIncompleteItems} item(ns) de venda estão sem custo de aquisição; a lucratividade ficará pendente até completar esses custos.`:''}`;
    if (dataStatus) dataStatus.textContent = 'SQLite conectado · vendas ativas';
    if (sidebarStatus) sidebarStatus.textContent = 'SQLite conectado';

    const brl = cents => cents===null||cents===undefined?'—':new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(cents)/100);
    const revenueMetric = document.querySelector('[data-metric="revenue"]');
    if (revenueMetric && summary?.indicators?.revenueCents !== null) revenueMetric.textContent = brl(summary.indicators.revenueCents);
    const grossProfitMetric = document.querySelector('[data-metric="gross-profit"]');
    if (grossProfitMetric && summary?.indicators?.grossProfitCents !== null) grossProfitMetric.textContent = brl(summary.indicators.grossProfitCents);
    const netProfitMetric = document.querySelector('[data-metric="net-profit"]');
    if (netProfitMetric && summary?.indicators?.netProfitCents !== null) netProfitMetric.textContent = brl(summary.indicators.netProfitCents);
    const receivableMetric = document.querySelector('[data-metric="receivables"]');
    if (receivableMetric && summary?.indicators?.receivablesCents !== null) receivableMetric.textContent = brl(summary.indicators.receivablesCents);
    const stockMetric = document.querySelector('[data-metric="inventory"]');
    if (stockMetric && summary?.indicators?.inventoryValueCents !== undefined) {
      stockMetric.textContent = new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(summary.indicators.inventoryValueCents/100);
    }
    const pendingValue = document.querySelector('.attention-row:nth-child(1) .attention-value');
    if (pendingValue && summary?.indicators?.pendingOrders !== undefined) pendingValue.textContent = summary.indicators.pendingOrders;
    const overdueValue = document.querySelector('.attention-row:nth-child(2) .attention-value');
    if (overdueValue && summary?.indicators?.overdueReceivables !== undefined) overdueValue.textContent = brl(summary.indicators.overdueReceivables);
    const lowStockValue = document.querySelector('.attention-row:nth-child(3) .attention-value');
    if (lowStockValue && summary?.indicators?.lowStockProducts !== undefined) lowStockValue.textContent = summary.indicators.lowStockProducts;
    const supplierCount = document.getElementById('supplierCountText');
    if (supplierCount && summary?.registryCounts) {
      supplierCount.textContent = summary.registryCounts.activeSuppliers === 0
        ? 'Nenhum fornecedor cadastrado'
        : `${summary.registryCounts.activeSuppliers} fornecedor(es) cadastrado(s)`;
    }
    if (window.ReportsUI?.refreshDashboard) await window.ReportsUI.refreshDashboard();
  } catch (error) {
    if (dot) dot.classList.add('status-dot-error');
    if (statusText) statusText.textContent = 'Falha na conexão local';
    if (noticeTitle) noticeTitle.textContent = 'Banco de dados indisponível';
    if (notice) notice.textContent = `${error.message} Verifique o terminal e execute npm run dev novamente.`;
    if (dataStatus) dataStatus.textContent = 'Sem conexão com SQLite';
    if (sidebarStatus) sidebarStatus.textContent = 'Verifique o servidor';
  }
}

function updateCurrentDate() {
  const dateElement = document.getElementById('currentDate');
  if (dateElement) {
    dateElement.textContent = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'long' }).format(new Date());
  }
}

navButtons.forEach((button) => button.addEventListener('click', () => {
  const page = button.dataset.page;
  if (page === 'dashboard') {
    window.location.hash = 'dashboard';
    renderDashboard();
    document.getElementById('sidebar').classList.remove('open');
  } else {
    renderModule(page);
  }
}));

document.querySelector('.brand').addEventListener('click', (event) => {
  event.preventDefault();
  window.location.hash = 'dashboard';
  renderDashboard();
});

document.getElementById('mobileMenu').addEventListener('click', () => {
  document.getElementById('sidebar').classList.toggle('open');
});

document.addEventListener('click', (event) => {
  const sidebar = document.getElementById('sidebar');
  const menuButton = document.getElementById('mobileMenu');
  if (window.innerWidth <= 820 && sidebar.classList.contains('open') && !sidebar.contains(event.target) && !menuButton.contains(event.target)) {
    sidebar.classList.remove('open');
  }
});

window.addEventListener('hashchange', () => {
  const page = window.location.hash.replace('#', '') || 'dashboard';
  if (page === 'dashboard') renderDashboard();
  else renderModule(page);
});

updateCurrentDate();
if (window.location.hash && window.location.hash !== '#dashboard') {
  renderModule(window.location.hash.slice(1));
} else {
  refreshSystemStatus();
}
