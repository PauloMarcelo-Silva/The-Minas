(() => {
  async function getDocument(id){
    const r=await fetch(`/api/orders/${encodeURIComponent(id)}/share-text`,{headers:{Accept:'application/json'}});
    const result=await r.json();
    if(!r.ok||!result.success)throw new Error(result.error?.message||'Não foi possível gerar o pedido.');
    return result.data;
  }
  function saveBlob(blob,name){const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),3000);}
  async function copy(id){
    const doc=await getDocument(id);
    if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(doc.text);return doc;}
    const area=document.createElement('textarea');area.value=doc.text;area.style.position='fixed';area.style.opacity='0';document.body.appendChild(area);area.select();const ok=document.execCommand('copy');area.remove();if(!ok)throw new Error('Seu navegador não permitiu copiar.');return doc;
  }
  async function pdf(id){
    const doc=await getDocument(id);
    const r=await fetch(`/api/orders/${encodeURIComponent(id)}/document.pdf`);
    if(!r.ok){let msg='Falha ao gerar PDF.';try{msg=(await r.json()).error?.message||msg;}catch{}throw new Error(msg);}
    const blob=await r.blob();saveBlob(blob,`${doc.filename_base}.pdf`);
  }
  function loadLogo(){return new Promise(resolve=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>resolve(null);img.src='/assets/de-minas-logo.png';});}
  async function png(id){
    const doc=await getDocument(id);
    const width=1080, pad=70, available=width-pad*2;
    const test=document.createElement('canvas').getContext('2d');
    const entries=[];
    function add(text,font='25px Arial',height=40,color='#283f33',space=0){
      test.font=font;
      const words=String(text).split(/\s+/);let line='';
      for(const word of words){
        if(!word)continue;
        const possible=line?`${line} ${word}`:word;
        if(line&&test.measureText(possible).width>available){entries.push({text:line,font,height,color});line=word;}
        else line=possible;
      }
      if(line)entries.push({text:line,font,height,color});
      if(space)entries.push({text:'',font,height:space,color});
    }
    add(`Pedido ${doc.number}`,'bold 34px Arial',54);
    add(`Cliente: ${doc.customer}`,'28px Arial',44);
    if(doc.registration_date)add(`Data do cadastro: ${new Date(doc.registration_date).toLocaleDateString('pt-BR')}`,'25px Arial',40);
    add(`Previsão de entrega: ${doc.date.split('-').reverse().join('/')}`,'25px Arial',40);
    add(`Situação: ${doc.status}`,'25px Arial',44,'#587262',28);
    add('PRODUTOS','bold 29px Arial',56,'#244e3d',12);
    for(const item of doc.items){
      add(`${item.number}. ${item.name}${item.code?' ['+item.code+']':''}`,'bold 27px Arial',46);
      add(`Quantidade: ${item.quantity}${item.estimated_pieces}`,'25px Arial',39);
      add(`Referência: ${item.unit_price} · Subtotal: ${item.subtotal}`,'24px Arial',38,'#506659');
      if(item.notes)add(`Obs.: ${item.notes}`,'23px Arial',35);
      entries.push({text:'',font:'20px Arial',height:25,color:'#000'});
    }
    add(`TOTAL ESTIMADO: ${doc.total}`,'bold 31px Arial',50,'#173b31',10);
    if(doc.total_incomplete)add('Atenção: há itens sem preço de referência.','22px Arial',40,'#a26d24');
    if(doc.notes)add(`Observações: ${doc.notes}`,'24px Arial',40);
    const entryHeight=entries.reduce((s,x)=>s+x.height,0);
    const height=Math.min(15000,Math.max(770,340+entryHeight+125));
    if(height>=15000)throw new Error('Pedido muito longo para uma única imagem PNG. Utilize o PDF.');
    const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
    const c=canvas.getContext('2d');
    c.fillStyle='#fcfdfa';c.fillRect(0,0,width,height);
    c.fillStyle='#173b31';c.fillRect(0,0,width,210);
    c.fillStyle='#d2b37a';c.fillRect(0,208,width,5);
    const logo=await loadLogo();
    if(logo){c.save();c.beginPath();c.arc(115,108,63,0,Math.PI*2);c.clip();c.drawImage(logo,52,45,126,126);c.restore();}
    else {c.fillStyle='#d2b37a';c.font='bold 32px Arial';c.fillText('DM',75,120);}
    c.fillStyle='#ffffff';c.font='bold 48px Arial';c.fillText('DE MINAS',212,105);
    c.fillStyle='#d5c6a6';c.font='23px Arial';c.fillText('PEDIDO DO CLIENTE',214,150);
    let y=282;
    for(const entry of entries){c.font=entry.font;c.fillStyle=entry.color;c.textBaseline='top';c.fillText(entry.text,pad,y);y+=entry.height;}
    c.fillStyle='#dfebe0';c.fillRect(pad,height-92,width-pad*2,2);
    c.fillStyle='#75877b';c.font='20px Arial';c.fillText('Documento de consulta · Faturamento após entrega',pad,height-58);
    await new Promise((resolve,reject)=>canvas.toBlob(blob=>{if(!blob)return reject(new Error('Falha na criação da imagem PNG.'));saveBlob(blob,`${doc.filename_base}.png`);resolve();},'image/png'));
    return doc;
  }
  window.OrderDocuments={copy,pdf,png};
})();
