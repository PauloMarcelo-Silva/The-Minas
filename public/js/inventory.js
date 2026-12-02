(() => {
  const main=document.getElementById('mainContent');
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const money=c=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format((Number(c)||0)/100);
  const fmt=(n,u)=>u==='kg'?`${(Number(n||0)/1000).toLocaleString('pt-BR',{minimumFractionDigits:3,maximumFractionDigits:3})} kg`:`${Number(n||0).toLocaleString('pt-BR')} ${Number(n)===1?'peça':'peças'}`;
  const dateNow=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
  const labels={purchase_entry:'Recebimento de compra',opening:'Estoque inicial',adjustment_in:'Ajuste de entrada',adjustment_out:'Ajuste de saída',loss:'Perda',damage:'Avaria',sale_exit:'Saída por entrega',conversion_out:'Conversão peça→kg (saída)',conversion_in:'Conversão peça→kg (entrada)'};
  async function api(url,opts={}){
    const r=await fetch(url,{...opts,headers:{Accept:'application/json',...(opts.body?{'Content-Type':'application/json'}:{}),...(opts.headers||{})}});
    let result;try{result=await r.json();}catch{throw new Error('Resposta inválida do servidor.');}
    if(!r.ok||!result.success)throw new Error(result.error?.message||`Erro ${r.status}`);
    return result.data;
  }
  function toast(message,type='success'){
    let el=document.getElementById('inventoryToast');if(!el){el=document.createElement('div');el.id='inventoryToast';el.className='catalog-toast';document.body.appendChild(el);}
    el.dataset.type=type;el.textContent=message;el.classList.add('visible');clearTimeout(toast.timer);toast.timer=setTimeout(()=>el.classList.remove('visible'),3500);
  }
  function dialog(title,content,submit,submitLabel='Salvar'){
    document.getElementById('inventoryDialog')?.remove();
    const el=document.createElement('dialog');el.className='catalog-dialog';el.id='inventoryDialog';
    el.innerHTML=`<form class="dialog-form"><div class="dialog-heading"><div><div class="eyebrow">ESTOQUE · ETAPA 6</div><h2>${esc(title)}</h2></div><button class="icon-btn" type="button" data-close>×</button></div><div class="dialog-body">${content}</div><div class="dialog-actions"><button class="secondary-btn" type="button" data-close>Cancelar</button><button class="primary-btn" type="submit">${esc(submitLabel)}</button></div></form>`;
    document.body.appendChild(el);el.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>el.close());
    el.querySelector('form').onsubmit=async e=>{e.preventDefault();const b=el.querySelector('[type="submit"]');if(!e.currentTarget.reportValidity())return;b.disabled=true;try{await submit(new FormData(e.currentTarget));el.close();}catch(err){toast(err.message,'error');b.disabled=false;}};
    el.showModal();return el;
  }
  async function openAdjustment(productId,productName,unit){
    const content=`<p class="form-hint">Produto: <strong>${esc(productName)}</strong> · Unidade: <strong>${unit==='kg'?'kg':'peça'}</strong>. Ajustes precisam de uma justificativa e ficam registrados no histórico.</p>
      <div class="form-grid" style="margin-top:16px">
      <label class="form-field"><span>Tipo *</span><select name="kind"><option value="opening">Estoque inicial</option><option value="adjustment_in">Ajuste de entrada</option><option value="adjustment_out">Ajuste de saída</option><option value="loss">Perda</option><option value="damage">Avaria</option></select></label>
      <label class="form-field"><span>Data *</span><input name="occurred_at" type="date" required value="${dateNow()}"></label>
      <label class="form-field"><span>Quantidade ${unit==='kg'?'(kg)':'(peças)'} *</span><input name="quantity" required min="${unit==='kg'?'0.001':'1'}" step="${unit==='kg'?'0.001':'1'}" type="number" placeholder="${unit==='kg'?'Ex.: 2.500':'Ex.: 5'}"></label>
      <label class="form-field"><span>Custo ${unit==='kg'?'por kg':'por peça'} (R$)</span><input name="unit_cost" type="number" min="0" step="0.01" placeholder="Opcional; aplicado às entradas"></label>
      <label class="form-field full"><span>Justificativa *</span><textarea name="reason" rows="3" minlength="3" maxlength="500" required placeholder="Ex.: contagem de estoque, perda por validade, saldo inicial conferido"></textarea></label>
      </div>`;
    dialog('Movimentar estoque',content,async data=>{
      const payload={productId,unit,kind:data.get('kind'),occurred_at:data.get('occurred_at'),quantity:data.get('quantity'),unit_cost:data.get('unit_cost'),reason:data.get('reason')};
      await api('/api/inventory/adjustments',{method:'POST',body:JSON.stringify(payload)});
      toast('Movimentação registrada e saldo atualizado.');
      await renderInventory();
    },'Registrar movimentação');
  }
  async function openConversion(productId,productName){
    const body=`<p class="form-hint">Converter peças para quilogramas com o <strong>peso real medido</strong>. O custo passa da posição em peças para a posição em kg sem ser duplicado. Essa operação é indicada quando o fornecedor entrega peças, mas você vende por peso.</p>
      <div class="form-grid" style="margin-top:16px">
        <label class="form-field"><span>Quantidade de peças *</span><input name="pieces" type="number" min="1" step="1" required></label>
        <label class="form-field"><span>Peso total aferido (kg) *</span><input name="weight_kg" type="number" min="0.001" step="0.001" required placeholder="Ex.: 2.480"></label>
        <label class="form-field"><span>Data *</span><input name="occurred_at" type="date" value="${dateNow()}" required></label>
        <label class="form-field full"><span>Justificativa *</span><textarea name="reason" required minlength="3" maxlength="500" rows="2" placeholder="Ex.: Pesagem das peças recebidas para venda por kg"></textarea></label>
      </div>`;
    dialog(`Converter peças em kg · ${productName}`,body,async data=>{
      await api('/api/inventory/conversions',{method:'POST',body:JSON.stringify({productId,pieces:data.get('pieces'),weight_kg:data.get('weight_kg'),occurred_at:data.get('occurred_at'),reason:data.get('reason')})});
      toast('Conversão registrada. Saldo de peças reduzido e peso real somado ao estoque em kg.');
      await renderInventory();
    },'Confirmar conversão');
  }
  async function openMovements(productId,productName){
    const rows=await api(`/api/inventory/movements?productId=${productId}&limit=100`);
    const content=rows.length?`<div class="table-wrap"><table class="data-table"><thead><tr><th>Data</th><th>Tipo</th><th>Movimento</th><th>Valor</th><th>Saldo após</th><th>Justificativa</th></tr></thead><tbody>${rows.map(x=>`<tr><td>${esc(x.occurred_at)}</td><td>${esc(labels[x.movement_type]||x.movement_type)}</td><td><strong>${x.quantity_delta>0?'+':''}${fmt(x.quantity_delta,x.unit)}</strong></td><td>${money(x.value_delta_cents)}</td><td>${fmt(x.quantity_after,x.unit)}</td><td>${esc(x.reason||'—')}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty-state"><strong>Nenhuma movimentação registrada.</strong></div>';
    const d=dialog(`Histórico · ${productName}`,content,async()=>{},'Fechar');
    const b=d.querySelector('[type="submit"]');b.type='button';b.onclick=()=>d.close();
  }
  async function openWeights(productId,productName){
    const rows=await api(`/api/inventory/weights?productId=${productId}`);
    const body=rows.length?`<div class="table-wrap"><table class="data-table"><thead><tr><th>Data</th><th>Recebimento</th><th>Peça</th><th>Peso real</th></tr></thead><tbody>${rows.map(x=>`<tr><td>${esc(x.received_at)}</td><td>${esc(x.receipt_number)}</td><td>${x.piece_sequence}</td><td>${fmt(x.weight_grams,'kg')}</td></tr>`).join('')}</tbody></table></div>`:'<p class="form-hint">Nenhuma pesagem individual registrada. Para registrar, utilize Compras → Receber e informe os pesos separados por ponto e vírgula.</p>';
    const d=dialog(`Pesagens individuais · ${productName}`,body,async()=>{},'Fechar');
    const b=d.querySelector('[type="submit"]');b.type='button';b.onclick=()=>d.close();
  }

  async function renderInventory(){
    main.innerHTML=`<section class="page-heading catalog-page-heading"><div><div class="eyebrow">CONTROLE FÍSICO · ETAPA 6</div><h1>Estoque de mercadorias</h1><p>Saldos de peças e kg, entradas de recebimentos e ajustes com custo médio móvel.</p></div><div class="heading-actions"><button class="secondary-btn" id="stockRefresh">Atualizar saldos</button></div></section>
      <div class="metric-grid inventory-metrics"><article class="metric-card"><div class="metric-top">Valor de estoque</div><div class="metric-value" id="inventoryValue">—</div><div class="metric-foot">Custo médio móvel das posições</div></article><article class="metric-card"><div class="metric-top">Peças registradas</div><div class="metric-value" id="inventoryPieces">—</div><div class="metric-foot">Somente itens contabilizados em peças</div></article><article class="metric-card"><div class="metric-top">Peso registrado</div><div class="metric-value" id="inventoryKg">—</div><div class="metric-foot">Somente itens contabilizados em kg</div></article><article class="metric-card"><div class="metric-top">Abaixo do mínimo</div><div class="metric-value" id="inventoryLow">—</div><div class="metric-foot">Produtos com mínimo configurado</div></article></div>
      <p class="form-hint">Peças e kg são contabilizados separadamente. Para vender por kg um queijo comprado por peça, utilize o botão Converter em kg e informe o peso total efetivamente aferido. Assim não haverá estoque duplicado. Os recebimentos são contabilizados automaticamente no estoque; cada entrada ocorre uma única vez.</p>
      <div class="catalog-toolbar" style="margin-top:18px"><label class="search-field"><span>⌕</span><input id="inventorySearch" type="search" placeholder="Buscar produto ou código"></label><select id="inventorySort" aria-label="Ordenar estoque"><option value="name">Produto: A–Z</option><option value="piece_desc">Peças: maior saldo</option><option value="piece_asc">Peças: menor saldo</option><option value="kg_desc">Kg: maior saldo</option><option value="kg_asc">Kg: menor saldo</option><option value="available_asc">Menor disponibilidade relativa</option><option value="value_desc">Maior valor investido</option><option value="low_first">Abaixo do mínimo primeiro</option></select><button class="secondary-btn" id="inventorySearchBtn">Pesquisar</button></div>
      <section class="panel catalog-panel"><div class="panel-heading"><div><h2>Saldos por produto e unidade</h2><p id="inventoryCount">Carregando...</p></div></div><div class="table-wrap" id="inventoryTable"></div></section>
      <footer class="page-footer"><span>DE MINAS ERP</span><span>Entradas, perdas e custo médio móvel</span><span>Etapa 6 · Estoque</span></footer>`;
    const load=async()=>{
      const query=document.getElementById('inventorySearch').value;
      let [rows,summary]=await Promise.all([api(`/api/inventory?q=${encodeURIComponent(query)}`),api('/api/inventory/summary')]);
      const mode=document.getElementById('inventorySort').value;
      rows=[...rows].sort((a,b)=>{const byName=()=>String(a.product_name).localeCompare(String(b.product_name),'pt-BR');const ratio=x=>Number(x.minimum_stock)>0?Number(x.free_quantity)/Number(x.minimum_stock):Number.POSITIVE_INFINITY;if(mode==='piece_desc'||mode==='piece_asc'){if(a.unit!==b.unit)return a.unit==='piece'?-1:1;return (mode==='piece_desc'?-1:1)*(Number(a.quantity)-Number(b.quantity))||byName();}if(mode==='kg_desc'||mode==='kg_asc'){if(a.unit!==b.unit)return a.unit==='kg'?-1:1;return (mode==='kg_desc'?-1:1)*(Number(a.quantity)-Number(b.quantity))||byName();}if(mode==='available_asc')return ratio(a)-ratio(b)||byName();if(mode==='value_desc')return Number(b.total_cost_cents)-Number(a.total_cost_cents)||byName();if(mode==='low_first')return (Number(b.low_stock)-Number(a.low_stock))||(ratio(a)-ratio(b))||byName();return byName();});
      document.getElementById('inventoryValue').textContent=money(summary.value_cents);
      document.getElementById('inventoryPieces').textContent=Number(summary.pieces||0).toLocaleString('pt-BR');
      document.getElementById('inventoryKg').textContent=fmt(summary.grams,'kg');
      document.getElementById('inventoryLow').textContent=summary.low_stock_positions;
      document.getElementById('inventoryCount').textContent=`${rows.length} posições de produto/unidade`;
      document.getElementById('inventoryTable').innerHTML=rows.length?`<table class="data-table"><thead><tr><th>Produto</th><th>Unidade</th><th>Saldo físico</th><th>Reservado</th><th>Disponível</th><th>Custo médio</th><th>Valor em estoque</th><th>Estoque mínimo</th><th>Operações</th></tr></thead><tbody>${rows.map(x=>`<tr><td><strong>${esc(x.product_name)}</strong><small class="table-sub">${esc(x.product_code||'Código não informado')}${x.unit==='kg'&&x.default_weight_grams?' · ~'+Math.round(x.quantity/x.default_weight_grams)+' peça(s) estimadas':''}</small></td><td>${x.unit==='kg'?'Quilograma':'Peça'}</td><td><strong>${fmt(x.quantity,x.unit)}</strong></td><td>${fmt(x.reserved,x.unit)}</td><td><strong>${fmt(x.free_quantity,x.unit)}</strong></td><td>${x.average_cost_cents_per_unit===null?'—':money(x.average_cost_cents_per_unit)+' / '+(x.unit==='kg'?'kg':'peça')}</td><td>${money(x.total_cost_cents)}</td><td>${x.low_stock?'<span class="status-pill pending">Abaixo do mínimo</span>':x.minimum_stock>0?fmt(x.minimum_stock,x.unit):'Não configurado'}</td><td class="row-actions">${x.unit==='piece'&&x.quantity>0?`<button class="table-action good" data-action="convert" data-id="${x.product_id}" data-name="${esc(x.product_name)}">Converter em kg</button>`:''}<button class="table-action" data-action="adjust" data-id="${x.product_id}" data-unit="${x.unit}" data-name="${esc(x.product_name)}">Movimentar</button><button class="table-action" data-action="history" data-id="${x.product_id}" data-name="${esc(x.product_name)}">Histórico</button><button class="table-action" data-action="weights" data-id="${x.product_id}" data-name="${esc(x.product_name)}">Pesagens</button></td></tr>`).join('')}</tbody></table>`:'<div class="empty-state"><strong>Nenhum produto cadastrado.</strong></div>';
    };
    document.getElementById('stockRefresh').onclick=()=>load().catch(e=>toast(e.message,'error'));
    document.getElementById('inventorySearchBtn').onclick=()=>load().catch(e=>toast(e.message,'error'));
    document.getElementById('inventorySort').onchange=()=>load().catch(e=>toast(e.message,'error'));
    document.getElementById('inventorySearch').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();load().catch(err=>toast(err.message,'error'));}});
    document.getElementById('inventoryTable').onclick=e=>{
      const b=e.target.closest('button[data-action]');if(!b)return;
      const action=b.dataset.action==='convert'?openConversion(Number(b.dataset.id),b.dataset.name):b.dataset.action==='adjust'?openAdjustment(Number(b.dataset.id),b.dataset.name,b.dataset.unit):b.dataset.action==='weights'?openWeights(Number(b.dataset.id),b.dataset.name):openMovements(Number(b.dataset.id),b.dataset.name);
      action.catch(err=>toast(err.message,'error'));
    };
    await load().catch(e=>toast(e.message,'error'));
  }
  window.InventoryUI={render:renderInventory};
})();
