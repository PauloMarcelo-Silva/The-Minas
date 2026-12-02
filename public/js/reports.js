(() => {
  const main = document.getElementById('mainContent');
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[char]));
  const brl = (cents) => cents===null||cents===undefined?'—':new Intl.NumberFormat('pt-BR', { style:'currency', currency:'BRL' }).format(Number(cents) / 100);
  const integer = (value) => new Intl.NumberFormat('pt-BR', { maximumFractionDigits:0 }).format(Number(value || 0));
  const kg = (grams) => `${new Intl.NumberFormat('pt-BR',{minimumFractionDigits:3,maximumFractionDigits:3}).format(Number(grams || 0)/1000)} kg`;
  const dateLabel = (value) => value ? new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeZone:'UTC'}).format(new Date(`${String(value).slice(0,10)}T12:00:00Z`)) : '—';
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };
  const monthNow = () => today().slice(0,7);

  async function api(url) {
    const response = await fetch(url, { headers:{Accept:'application/json'} });
    const envelope = await response.json().catch(() => null);
    if (!response.ok || !envelope?.success) throw new Error(envelope?.error?.message || `Falha ao consultar relatório (${response.status}).`);
    return envelope.data;
  }
  function toast(message, type='success') {
    let node = document.getElementById('reportsToast');
    if (!node) { node=document.createElement('div'); node.id='reportsToast'; node.className='catalog-toast'; document.body.appendChild(node); }
    node.textContent=message; node.dataset.type=type; node.classList.add('visible'); clearTimeout(toast.timer); toast.timer=setTimeout(()=>node.classList.remove('visible'),3500);
  }
  function queryString(range) { return new URLSearchParams({from:range.from,to:range.to}).toString(); }
  function monthRange(month) {
    const [year, mm] = month.split('-').map(Number);
    const last = new Date(Date.UTC(year, mm, 0)).getUTCDate();
    return {from:`${year}-${String(mm).padStart(2,'0')}-01`,to:`${year}-${String(mm).padStart(2,'0')}-${String(last).padStart(2,'0')}`};
  }
  function defaultDashboardRange() {
    const month = monthNow();
    const range = monthRange(month);
    range.to = today();
    return range;
  }
  function metricText(selector, value) {
    const node=document.querySelector(selector); if(node)node.textContent=brl(value);
  }
  function renderLineChart(container, rows) {
    if (!container) return;
    if (!rows?.length || rows.every(row=>!Number(row.revenue_cents) && !Number(row.net_result_cents))) {
      container.innerHTML='<div class="empty-state compact"><strong>Sem movimentação no período</strong><p>Os gráficos serão preenchidos quando houver vendas e despesas registradas.</p></div>'; return;
    }
    const width=640,height=230,padL=48,padR=18,padT=18,padB=42;
    const values=rows.flatMap(r=>r.net_result_cents===null?[Number(r.revenue_cents||0)]:[Number(r.revenue_cents||0),Number(r.net_result_cents||0)]);
    let min=Math.min(0,...values),max=Math.max(1,...values); if(min===max)max=min+1;
    const x=i=>padL+(rows.length===1?(width-padL-padR)/2:i*(width-padL-padR)/(rows.length-1));
    const y=v=>padT+(max-v)*(height-padT-padB)/(max-min);
    const revenue=rows.map((r,i)=>`${x(i)},${y(Number(r.revenue_cents||0))}`).join(' ');
    const netSegments=[];let netSegment=[];rows.forEach((r,i)=>{if(r.net_result_cents===null||r.net_result_cents===undefined){if(netSegment.length>1)netSegments.push(netSegment.join(' '));netSegment=[];}else netSegment.push(`${x(i)},${y(Number(r.net_result_cents))}`);});if(netSegment.length>1)netSegments.push(netSegment.join(' '));
    const netMarkup=netSegments.map(points=>`<polyline points="${points}" class="chart-line profit-line"/>`).join('');
    const labelEvery=Math.max(1,Math.ceil(rows.length/10));
    const labels=rows.map((r,i)=>{if(i%labelEvery!==0&&i!==rows.length-1)return '';const label=r.period.length===10?r.period.slice(8,10)+'/'+r.period.slice(5,7):r.period.slice(5,7)+'/'+r.period.slice(2,4);return `<text x="${x(i)}" y="${height-13}" text-anchor="middle">${esc(label)}</text>`;}).join('');
    const ticks=Array.from({length:5},(_,i)=>{const v=min+(max-min)*i/4;const yy=y(v);return `<line x1="${padL}" y1="${yy}" x2="${width-padR}" y2="${yy}" class="chart-gridline"/><text x="${padL-8}" y="${yy+3}" text-anchor="end">${esc(shortMoney(v))}</text>`;}).join('');
    const revenuePoints=rows.map((r,i)=>`<circle cx="${x(i)}" cy="${y(Number(r.revenue_cents||0))}" r="3.5" class="chart-point revenue-point"><title>${esc(r.period)} · ${brl(r.revenue_cents)}</title></circle>`).join('');
    const netPoints=rows.map((r,i)=>r.net_result_cents===null||r.net_result_cents===undefined?'':`<circle cx="${x(i)}" cy="${y(Number(r.net_result_cents))}" r="3.5" class="chart-point profit-point"><title>${esc(r.period)} · ${brl(r.net_result_cents)}</title></circle>`).join('');
    container.innerHTML=`<div class="chart-legend"><span><i class="legend-dot revenue"></i>Faturamento</span><span><i class="legend-dot profit"></i>Resultado líquido</span></div><svg class="report-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Gráfico de faturamento e resultado líquido">${ticks}<polyline points="${revenue}" class="chart-line revenue-line"/>${netMarkup}${revenuePoints}${netPoints}${labels}</svg>`;
  }
  function shortMoney(cents) {
    const value=Number(cents||0)/100;
    if(Math.abs(value)>=1000000)return `R$ ${(value/1000000).toFixed(1).replace('.',',')} mi`;
    if(Math.abs(value)>=1000)return `R$ ${(value/1000).toFixed(0)} mil`;
    return `R$ ${value.toFixed(0)}`;
  }
  function renderBars(container, rows, labelField, valueField, formatter=brl) {
    if(!container)return;
    if(!rows?.length){container.innerHTML='<div class="empty-state compact"><strong>Sem dados para o período</strong></div>';return;}
    const max=Math.max(1,...rows.map(r=>Number(r[valueField]||0)));
    container.innerHTML=rows.slice(0,8).map(row=>`<div class="report-bar-row"><div class="report-bar-label"><span title="${esc(row[labelField])}">${esc(row[labelField])}</span><strong>${esc(formatter(row[valueField]))}</strong></div><div class="report-bar-track"><span style="width:${Math.max(1,Number(row[valueField]||0)/max*100)}%"></span></div></div>`).join('');
  }
  function renderActivity(container, rows) {
    if(!container)return;
    if(!rows?.length){container.innerHTML='<div class="empty-state compact"><strong>Nenhuma atividade registrada</strong><p>Os lançamentos aparecerão aqui quando forem realizados.</p></div>';return;}
    container.innerHTML=rows.slice(0,8).map(row=>`<div class="report-activity-row"><div class="activity-bullet ${row.direction==='inflow'?'in':'out'}"></div><div class="activity-main"><strong>${esc(row.event_type)} · ${esc(row.description)}</strong><small>${esc(row.reference)} · ${dateLabel(row.occurred_at)}</small></div><strong class="activity-amount ${row.direction==='inflow'?'cash-in':'cash-out'}">${brl(row.amount_cents)}</strong></div>`).join('');
  }
  async function refreshDashboard() {
    const monthInput=document.getElementById('dashboardMonth');
    const apply=document.getElementById('dashboardApply');
    if(!monthInput)return;
    if(!monthInput.value)monthInput.value=monthNow();
    if(apply && !apply.dataset.bound){apply.dataset.bound='1';apply.addEventListener('click',()=>refreshDashboard().catch(e=>toast(e.message,'error')));}
    const range=monthRange(monthInput.value);
    if(monthInput.value===monthNow())range.to=today();
    try {
      const data=await api(`/api/reports/overview?${queryString(range)}`);
      const summary=data.summary;
      metricText('[data-metric="revenue"]',summary.revenue_cents);
      metricText('[data-metric="gross-profit"]',summary.gross_profit_cents);
      metricText('[data-metric="net-profit"]',summary.net_result_cents);
      metricText('[data-metric="receivables"]',summary.receivables_open_cents);
      metricText('[data-metric="inventory"]',data.stock.summary.value_cents);
      const period=document.getElementById('dashboardDataStatus');
      if(period)period.textContent=`${dateLabel(range.from)} a ${dateLabel(range.to)}`;
      renderLineChart(document.getElementById('dashboardTrendChart'),data.trends);
      renderBars(document.getElementById('dashboardExpenseChart'),data.expenses_by_category,'category_name','amount_cents');
      renderBars(document.getElementById('dashboardProductChart'),data.top_products,'product_name','revenue_cents');
      renderBars(document.getElementById('dashboardSupplierChart'),data.suppliers.filter(r=>Number(r.purchase_total_cents)>0),'supplier_name','purchase_total_cents');
      renderActivity(document.getElementById('dashboardActivity'),data.recent_activity);
    } catch(error) { toast(error.message,'error'); }
  }
  function table(headers, rows, empty='Nenhum registro encontrado no período.') {
    if(!rows?.length)return `<div class="empty-state compact"><strong>${esc(empty)}</strong></div>`;
    return `<div class="table-wrap"><table class="data-table"><thead><tr>${headers.map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
  }
  function exportButton(type, range) { return `<button class="secondary-btn report-export" data-export="${esc(type)}">⇩ Exportar CSV</button>`; }
  function renderTables(data, range) {
    const products=table(['Produto','Vendas','Peças','Peso','Faturamento','Custo','Lucro bruto'],data.top_products.map(r=>`<tr><td><strong>${esc(r.product_name)}</strong><span class="table-sub">${esc(r.product_code||'Sem código')}</span></td><td>${integer(r.sale_count)}</td><td>${integer(r.pieces_sold)}</td><td>${kg(r.grams_sold)}</td><td>${brl(r.revenue_cents)}</td><td>${brl(r.cogs_cents)}</td><td><strong>${brl(r.gross_profit_cents)}</strong></td></tr>`));
    const customers=table(['Cliente','Faturamento','Custo mercadoria','Lucro bruto','Rateio viagens','Contribuição'],data.customers.map(r=>`<tr><td><strong>${esc(r.customer_name)}</strong></td><td>${brl(r.revenue_cents)}</td><td>${brl(r.cogs_cents)}</td><td>${brl(r.gross_profit_cents)}</td><td>${brl(r.trip_cost_cents)}</td><td><strong>${brl(r.contribution_after_trip_cents)}</strong></td></tr>`));
    const suppliers=table(['Fornecedor','Compras','Total estimado','Recebidas','Pendentes'],data.suppliers.map(r=>`<tr><td><strong>${esc(r.supplier_name)}</strong></td><td>${integer(r.purchase_count)}</td><td>${brl(r.purchase_total_cents)}</td><td>${integer(r.received_count)}</td><td>${integer(r.pending_count)}</td></tr>`));
    const sales=table(['Venda','Data','Cliente','Pedido','Entrega','Faturamento','Custo','Lucro bruto'],data.sales.map(r=>`<tr><td><strong>${esc(r.sale_number)}</strong></td><td>${dateLabel(r.sold_at)}</td><td>${esc(r.customer_name)}</td><td>${esc(r.order_number)}</td><td>${esc(r.delivery_number)}</td><td>${brl(r.total_cents)}</td><td>${brl(r.cogs_cents)}</td><td><strong>${r.cogs_cents===null?'—':brl(Number(r.total_cents)-Number(r.cogs_cents))}</strong></td></tr>`));
    const expenses=table(['Data','Categoria','Descrição','Valor','Situação','Viagem'],data.expenses.map(r=>`<tr><td>${dateLabel(r.competence_date||r.incurred_on)}</td><td>${esc(r.category_name)}</td><td><strong>${esc(r.description)}</strong></td><td>${brl(r.amount_cents)}</td><td>${esc(({paid:'Pago',pending:'Pendente'}[r.status]||r.status))}</td><td>${esc(r.trip_destination||'—')}</td></tr>`));
    const stock=table(['Produto','Peças','Peso','Valor investido'],data.stock.products.filter(r=>r.pieces||r.grams||r.stock_value_cents).map(r=>`<tr><td><strong>${esc(r.product_name)}</strong></td><td>${integer(r.pieces)}</td><td>${kg(r.grams)}</td><td><strong>${brl(r.stock_value_cents)}</strong></td></tr>`));
    return `
      <section class="report-section"><div class="report-section-heading"><div><h2>Produtos mais vendidos</h2><p>Quantidade, faturamento e margem por produto.</p></div>${exportButton('products',range)}</div>${products}</section>
      <section class="report-section"><div class="report-section-heading"><div><h2>Desempenho por cliente</h2><p>Receita, custo das mercadorias e contribuição após rateio de viagem.</p></div>${exportButton('customers',range)}</div>${customers}</section>
      <section class="report-section"><div class="report-section-heading"><div><h2>Compras por fornecedor</h2><p>Pedidos de compra criados no período, sem incluir compras canceladas no total.</p></div>${exportButton('suppliers',range)}</div>${suppliers}</section>
      <section class="report-section"><div class="report-section-heading"><div><h2>Vendas detalhadas</h2><p>Uma linha por venda/entrega confirmada.</p></div>${exportButton('sales',range)}</div>${sales}</section>
      <section class="report-section"><div class="report-section-heading"><div><h2>Despesas por competência</h2><p>Despesas não canceladas no período.</p></div>${exportButton('expenses',range)}</div>${expenses}</section>
      <section class="report-section"><div class="report-section-heading"><div><h2>Posição atual do estoque</h2><p>Posição atual, não uma posição histórica retroativa.</p></div>${exportButton('inventory',range)}</div>${stock}</section>
      <section class="report-section"><div class="report-section-heading"><div><h2>Fluxo de caixa realizado</h2><p>Entradas e saídas efetivamente lançadas.</p></div>${exportButton('cashflow',range)}</div><p class="form-hint">Use Exportar CSV para obter o detalhamento completo de caixa do período.</p></section>`;
  }
  function renderReportsPage() {
    main.innerHTML=`<section class="module-view reports-page">
      <div class="module-hero"><div class="eyebrow">GESTÃO · ETAPA 9.3</div><h1>Dashboard e relatórios</h1><p>Analise o desempenho comercial, financeiro, estoque e fornecedores com base nos dados registrados no De Minas ERP.</p></div>
      <section class="report-filter-panel panel"><div class="report-filter-heading"><div><h2>Período de análise</h2><p>Selecione dia, mês, ano ou intervalo personalizado.</p></div><button class="secondary-btn" id="reportPrint">Imprimir / salvar PDF</button></div>
        <div class="report-filter-grid"><label class="form-field"><span>Tipo de período</span><select id="reportMode"><option value="month">Mês</option><option value="day">Dia</option><option value="year">Ano</option><option value="custom">Período personalizado</option></select></label>
        <label class="form-field" id="reportDayField" hidden><span>Dia</span><input type="date" id="reportDay" value="${today()}"></label>
        <label class="form-field" id="reportMonthField"><span>Mês</span><input type="month" id="reportMonth" value="${monthNow()}"></label>
        <label class="form-field" id="reportYearField" hidden><span>Ano</span><input type="number" id="reportYear" min="2000" max="2100" value="${today().slice(0,4)}"></label>
        <label class="form-field" id="reportFromField" hidden><span>Data inicial</span><input type="date" id="reportFrom" value="${defaultDashboardRange().from}"></label>
        <label class="form-field" id="reportToField" hidden><span>Data final</span><input type="date" id="reportTo" value="${today()}"></label>
        <button class="primary-btn" id="reportApply">Aplicar filtros</button></div>
        <div class="report-period-caption" id="reportPeriodCaption">Aguardando consulta.</div></section>
      <div id="reportsResult"><div class="panel empty-state"><strong>Carregando relatórios...</strong></div></div>
      <footer class="page-footer"><span>De Minas ERP</span><span>Gestão simples, operação organizada.</span><span>Relatórios gerenciais · Etapa 9.3</span></footer>
    </section>`;
    const mode=document.getElementById('reportMode');
    const toggle=()=>{
      const value=mode.value;
      document.getElementById('reportDayField').hidden=value!=='day';
      document.getElementById('reportMonthField').hidden=value!=='month';
      document.getElementById('reportYearField').hidden=value!=='year';
      document.getElementById('reportFromField').hidden=value!=='custom';
      document.getElementById('reportToField').hidden=value!=='custom';
    };
    mode.addEventListener('change',toggle); toggle();
    document.getElementById('reportApply').addEventListener('click',()=>loadReports().catch(e=>toast(e.message,'error')));
    document.getElementById('reportPrint').addEventListener('click',()=>window.print());
    loadReports().catch(e=>toast(e.message,'error'));
  }
  function selectedRange() {
    const mode=document.getElementById('reportMode').value;
    if(mode==='day'){const day=document.getElementById('reportDay').value;return {from:day,to:day};}
    if(mode==='month')return monthRange(document.getElementById('reportMonth').value);
    if(mode==='year'){const year=Number(document.getElementById('reportYear').value);if(!Number.isInteger(year)||year<2000||year>2100)throw new Error('Informe um ano entre 2000 e 2100.');return {from:`${year}-01-01`,to:`${year}-12-31`};}
    const from=document.getElementById('reportFrom').value,to=document.getElementById('reportTo').value;
    if(!from||!to)throw new Error('Informe as duas datas do período personalizado.');
    if(from>to)throw new Error('A data inicial não pode ser posterior à final.');
    return {from,to};
  }
  function changeLabel(value) {
    if(value===null)return 'Sem base no período anterior';
    const sign=value>0?'+':'';return `${sign}${new Intl.NumberFormat('pt-BR',{maximumFractionDigits:1}).format(value)}% vs. período anterior`;
  }
  async function loadReports() {
    const range=selectedRange();
    const button=document.getElementById('reportApply');button.disabled=true;button.textContent='Consultando...';
    try {
      const data=await api(`/api/reports/overview?${queryString(range)}`);
      const s=data.summary,c=data.comparison;
      document.getElementById('reportPeriodCaption').textContent=`Período: ${dateLabel(range.from)} a ${dateLabel(range.to)} · Comparação: ${dateLabel(c.previous_from)} a ${dateLabel(c.previous_to)}`;
      const metric=(label,value,change,cls='')=>`<article class="metric-card"><div class="metric-top"><span>${esc(label)}</span></div><div class="metric-value report-metric-value ${cls}">${brl(value)}</div><div class="metric-foot">${esc(change)}</div></article>`;
      const trend=table(['Período','Faturamento','Lucro bruto','Despesas','Resultado líquido','Entradas caixa','Saídas caixa'],data.trends.map(r=>`<tr><td><strong>${esc(r.period)}</strong></td><td>${brl(r.revenue_cents)}</td><td>${brl(r.gross_profit_cents)}</td><td>${brl(r.expenses_cents)}</td><td><strong>${brl(r.net_result_cents)}</strong></td><td>${brl(r.cash_in_cents)}</td><td>${brl(r.cash_out_cents)}</td></tr>`));
      document.getElementById('reportsResult').innerHTML=`
        ${s.costs_complete===false?`<div class="record-management-notice"><strong>Lucratividade parcialmente indisponível</strong><p>${integer(s.costs_incomplete_items)} item(ns) de venda estão sem custo de aquisição informado. O faturamento continua correto, mas lucro bruto e resultado líquido ficam como pendentes até completar esses custos.</p></div>`:''}
        <section class="report-metrics-grid">
          ${metric('Faturamento',s.revenue_cents,changeLabel(c.revenue_change_pct))}
          ${metric('Lucro bruto',s.gross_profit_cents,changeLabel(c.gross_profit_change_pct))}
          ${metric('Despesas operacionais',s.operating_expenses_cents,changeLabel(c.expenses_change_pct))}
          ${metric('Resultado líquido',s.net_result_cents,changeLabel(c.net_result_change_pct),'report-net-result')}
          ${metric('Fluxo de caixa líquido',s.net_cash_flow_cents,'Entradas menos saídas realizadas')}
          ${metric('A receber em aberto',s.receivables_open_cents,`Em atraso: ${brl(s.receivables_overdue_cents)}`)}
        </section>
        <section class="dashboard-grid report-chart-grid"><article class="panel chart-panel"><div class="panel-heading"><div><h2>Faturamento e resultado</h2><p>${data.period.granularity==='day'?'Evolução diária':'Evolução mensal'} do período.</p></div></div><div id="reportTrendChart" class="report-line-chart"></div></article>
        <article class="panel"><div class="panel-heading"><div><h2>Despesas por categoria</h2><p>Valor por categoria de despesa.</p></div></div><div id="reportExpenseChart" class="report-bars"></div></article></section>
        <section class="dashboard-grid report-chart-grid"><article class="panel"><div class="panel-heading"><div><h2>Valor investido em estoque</h2><p>Reconstrução mensal com base no histórico de movimentações.</p></div></div><div id="reportStockChart" class="report-bars"></div><div class="panel-note">Posição atual: ${brl(data.stock.summary.value_cents)} · ${integer(data.stock.summary.products_with_stock)} produto(s) com saldo.</div></article>
        <article class="panel"><div class="panel-heading"><div><h2>Compras por fornecedor</h2><p>Valor estimado das compras criadas no período.</p></div></div><div id="reportSupplierChart" class="report-bars"></div></article></section>
        <section class="report-section"><div class="report-section-heading"><div><h2>Comparação de períodos</h2><p>Variação percentual em relação ao intervalo imediatamente anterior, com a mesma duração.</p></div></div><div class="report-comparison-grid"><div><span>Período anterior</span><strong>${dateLabel(c.previous_from)} a ${dateLabel(c.previous_to)}</strong></div><div><span>Faturamento anterior</span><strong>${brl(c.previous_summary.revenue_cents)}</strong></div><div><span>Lucro bruto anterior</span><strong>${brl(c.previous_summary.gross_profit_cents)}</strong></div><div><span>Resultado líquido anterior</span><strong>${brl(c.previous_summary.net_result_cents)}</strong></div></div></section>
        <section class="report-section"><div class="report-section-heading"><div><h2>Resumo por período</h2><p>Indicadores agrupados conforme o intervalo selecionado.</p></div><button class="secondary-btn report-export" data-export="sales">⇩ Exportar vendas CSV</button></div>${trend}</section>
        ${renderTables(data,range)}`;
      renderLineChart(document.getElementById('reportTrendChart'),data.trends);
      renderBars(document.getElementById('reportExpenseChart'),data.expenses_by_category,'category_name','amount_cents');
      renderBars(document.getElementById('reportStockChart'),data.stock.evolution,'period','stock_value_cents');
      renderBars(document.getElementById('reportSupplierChart'),data.suppliers.filter(r=>r.purchase_total_cents>0),'supplier_name','purchase_total_cents');
      document.querySelectorAll('[data-export]').forEach(btn=>btn.addEventListener('click',()=>downloadCsv(btn.dataset.export,range)));
    } finally {button.disabled=false;button.textContent='Aplicar filtros';}
  }
  function downloadCsv(type, range) {
    const params=queryString(range);
    const link=document.createElement('a');link.href=`/api/reports/export/${encodeURIComponent(type)}.csv?${params}`;link.download=`de-minas-${type}-${range.from}-a-${range.to}.csv`;
    document.body.appendChild(link);link.click();link.remove();
  }
  window.ReportsUI={render:renderReportsPage,refreshDashboard};
})();
