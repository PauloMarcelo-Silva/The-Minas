'use strict';
const { getOrder } = require('./orders.service');
const { AppError } = require('./catalog.service');
const brl=(cents)=>cents===null||cents===undefined?'Não informado':(Number(cents)/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const kg=(grams)=>(Number(grams)/1000).toLocaleString('pt-BR',{minimumFractionDigits:3,maximumFractionDigits:3});
const friendlyDate=(iso)=>{
  if(!iso)return '—';
  const value=String(iso);
  if(value.includes('T')){const date=new Date(value);if(!Number.isNaN(date.getTime()))return `${String(date.getDate()).padStart(2,'0')}/${String(date.getMonth()+1).padStart(2,'0')}/${date.getFullYear()}`;}
  const [a,m,d]=value.slice(0,10).split('-');
  return `${d}/${m}/${a}`;
};
const statusText={draft:'Rascunho',confirmed:'Confirmado',partially_delivered:'Parcialmente entregue',delivered:'Entregue',cancelled:'Cancelado'};

function buildOrderDocument(db,id){
  const order=getOrder(db,id);
  const items=order.items.map((item,i)=>{
    const product=db.prepare('SELECT default_weight_grams FROM products WHERE id=?').get(item.product_id);
    const qtyText=item.unit==='kg'?`${kg(item.weight_grams)} kg`:`${item.quantity_pieces} ${item.quantity_pieces===1?'peça':'peças'}`;
    const estimate=item.unit==='kg'&&product?.default_weight_grams?` (~${Math.max(1,Math.round(item.weight_grams/product.default_weight_grams))} peças, estimativa)` : '';
    const unitPrice=item.quoted_unit_price_cents===null?'Sem preço':`${brl(item.quoted_unit_price_cents)}/${item.unit==='kg'?'kg':'peça'}`;
    return {number:i+1,name:item.product_name,code:item.product_code||'',quantity:qtyText,estimated_pieces:estimate,unit_price:unitPrice,subtotal:brl(item.estimated_total_cents),notes:item.notes||''};
  });
  const lines=[
    'DE MINAS - PEDIDO DO CLIENTE',
    `Pedido: ${order.order_number}`,
    `Cliente: ${order.customer_name}`,
    `Data do cadastro: ${friendlyDate(order.created_at || order.ordered_at)}`,
    `Previsão de entrega: ${friendlyDate(order.expected_delivery_date || order.ordered_at)}`,
    `Situação: ${statusText[order.status]||order.status}`,
    '',
    'PRODUTOS'
  ];
  for(const item of items){
    lines.push(`${item.number}. ${item.name}${item.code?` [${item.code}]`:''}`);
    lines.push(`   Quantidade: ${item.quantity}${item.estimated_pieces}`);
    lines.push(`   Referência: ${item.unit_price} | Subtotal: ${item.subtotal}`);
    if(item.notes) lines.push(`   Observação: ${item.notes}`);
    lines.push('');
  }
  lines.push(`TOTAL ESTIMADO: ${brl(order.estimated_total_cents)}`);
  if(order.price_incomplete) lines.push('Atenção: existem produtos sem preço de referência; total incompleto.');
  if(order.notes){lines.push('');lines.push(`Observações do pedido: ${order.notes}`);}
  lines.push('');lines.push('Documento de consulta. Faturamento sujeito à entrega efetiva.');
  const customerSlug=String(order.customer_name).normalize('NFD').replace(/[\u0300-\u036f]/g,'')
    .replace(/[^a-zA-Z0-9 -]/g,'').trim().replace(/\s+/g,'-').slice(0,75)||'Cliente';
  const filenameDate = order.expected_delivery_date || order.ordered_at;
  const filenameBase=`${filenameDate}_${customerSlug}_${order.order_number}`;
  return {id:order.id,number:order.order_number,customer:order.customer_name,date:filenameDate,registration_date:order.created_at,expected_delivery_date:filenameDate,
    filename_base:filenameBase,
    status:statusText[order.status]||order.status,items,total:brl(order.estimated_total_cents),
    total_incomplete:order.price_incomplete,notes:order.notes||'',text:lines.join('\n')};
}

// PDF A4, Helvetica embutida como fonte padrão do leitor; sem dependências externas.
// ISO-8859-1/WinAnsi mantém os caracteres mais comuns do português.
function pdfEscape(value){
  return String(value).replace(/[\u2013\u2014]/g,'-').replace(/[\u2018\u2019]/g,"'")
    .replace(/[\u201c\u201d]/g,'"').replace(/[^\x20-\x7e\xa0-\xff]/g,'?')
    .replace(/\\/g,'\\\\').replace(/\(/g,'\\(').replace(/\)/g,'\\)');
}
function wrapLine(value,width=88){
  const str=String(value);
  if(str.length<=width) return [str];
  const words=str.split(' '),out=[];let line='';
  for(const word of words){
    if(!word) continue;
    if(line && (line.length+1+word.length)>width){out.push(line);line='';}
    if(word.length>width){if(line){out.push(line);line='';}for(let i=0;i<word.length;i+=width)out.push(word.slice(i,i+width));}
    else line=line?`${line} ${word}`:word;
  }
  if(line)out.push(line);
  return out.length?out:[''];
}
function generatePdf(doc){
  const lines=[];
  for(const raw of doc.text.split('\n'))lines.push(...wrapLine(raw,88));
  const maxLines=48, pages=[];
  for(let i=0;i<lines.length;i+=maxLines) pages.push(lines.slice(i,i+maxLines));
  if(!pages.length)pages.push([]);
  const objects=[null];
  const add=(value)=>{objects.push(value);return objects.length-1;};
  const catalog=add(''); const rootPages=add('');
  const font=add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const bold=add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const pageIds=[];
  for(let i=0;i<pages.length;i++){
    const content=[];
    content.push('0.10 0.24 0.18 rg 0 785 595 57 re f');
    content.push('0.84 0.70 0.43 rg 0 782 595 3 re f');
    content.push('BT /F2 18 Tf 1 1 1 rg 45 803 Td (DE MINAS) Tj ET');
    content.push('0.15 0.26 0.20 rg');
    const top=750;
    pages[i].forEach((line,j)=>{
      const isHeader=line==='PRODUTOS'||line.startsWith('TOTAL ESTIMADO:');
      const fontRef=isHeader?'/F2':'/F1';
      const size=isHeader?11:10;
      content.push(`BT ${fontRef} ${size} Tf 0.18 0.30 0.22 rg 45 ${top-14*j} Td (${pdfEscape(line)}) Tj ET`);
    });
    content.push('0.65 0.70 0.65 rg 45 48 505 0.5 re f');
    content.push(`BT /F1 8 Tf 0.50 0.55 0.50 rg 45 32 Td (Documento de consulta - Pag. ${i+1} de ${pages.length}) Tj ET`);
    const stream=content.join('\n')+'\n';
    const bytes=Buffer.from(stream,'latin1');
    const contents=add({stream:bytes,head:`<< /Length ${bytes.length} >>`});
    const page=add(`<< /Type /Page /Parent ${rootPages} 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${font} 0 R /F2 ${bold} 0 R >> >> /Contents ${contents} 0 R >>`);
    pageIds.push(page);
  }
  objects[rootPages]=`<< /Type /Pages /Count ${pageIds.length} /Kids [${pageIds.map(i=>`${i} 0 R`).join(' ')}] >>`;
  objects[catalog]=`<< /Type /Catalog /Pages ${rootPages} 0 R >>`;
  const chunks=[Buffer.from('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n','latin1')],offsets=[0];
  let offset=chunks[0].length;
  function append(b){chunks.push(b);offset+=b.length;}
  for(let i=1;i<objects.length;i++){
    offsets[i]=offset;
    append(Buffer.from(`${i} 0 obj\n`,'ascii'));
    if(typeof objects[i]==='object'){
      append(Buffer.from(objects[i].head+'\nstream\n','ascii'));
      append(objects[i].stream);
      append(Buffer.from('endstream\nendobj\n','ascii'));
    } else append(Buffer.from(objects[i]+'\nendobj\n','latin1'));
  }
  const xref=offset;
  append(Buffer.from(`xref\n0 ${objects.length}\n0000000000 65535 f \n`,'ascii'));
  for(let i=1;i<objects.length;i++)append(Buffer.from(`${String(offsets[i]).padStart(10,'0')} 00000 n \n`,'ascii'));
  append(Buffer.from(`trailer\n<< /Size ${objects.length} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`,'ascii'));
  return Buffer.concat(chunks);
}
module.exports={buildOrderDocument,generatePdf};
