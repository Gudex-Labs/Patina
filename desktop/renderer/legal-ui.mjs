// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

// Plain text only; legal content is never interpreted as HTML or navigated to a URL.
export function mountLegalDocuments(host,api,ru){
 const names=ru?['Условия использования','Политика конфиденциальности','MIT License','Лицензия ресурсов','Сторонние компоненты','Авторские права и уведомления']:['Terms of use','Privacy policy','MIT License','Asset license','Third-party notices','Copyright and notices'];
 const ids=['terms','privacy','mit','assets','thirdParty','notices'];
 const nav=document.createElement('div');nav.className='legal-nav';
 const heading=document.createElement('h3');heading.textContent=ru?'Юридические документы':'Legal documents';
 const status=document.createElement('p');status.className='legal-status';status.setAttribute('role','status');
 const content=document.createElement('pre');content.className='legal-text';content.tabIndex=0;content.setAttribute('aria-label',ru?'Текст документа':'Document text');
 let sequence=0;const buttons=ids.map((id,i)=>{const b=document.createElement('button');b.type='button';b.textContent=names[i];b.setAttribute('aria-pressed','false');b.addEventListener('click',()=>void select(id));nav.append(b);return b;});
 async function select(id){const ticket=++sequence;buttons.forEach((b,i)=>b.setAttribute('aria-pressed',String(ids[i]===id)));content.textContent='';status.textContent=ru?'Загрузка…':'Loading…';try{const result=await api?.(id);if(ticket!==sequence||!host.isConnected)return;if(!result||typeof result.text!=='string')throw Error('Unavailable');status.textContent=result.draft?(ru?'Редакция на согласовании · не вступила в силу':'Under review · not in force'):'';content.textContent=result.text;content.scrollTop=0;}catch{if(ticket===sequence&&host.isConnected)status.textContent=ru?'Документ недоступен.':'Document unavailable.';}}
 host.replaceChildren(heading,nav,status,content);void select('terms');
}
