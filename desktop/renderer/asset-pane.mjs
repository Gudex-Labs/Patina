// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

const dragFormat='application/x-patina-asset';
const available=['material','smart-material','smart-mask','brush','mask','alpha','texture','environment'];
const deferred=[];
const words={
  en:{all:'All assets',search:'Search assets',category:'All categories',tag:'All tags',favorites:'Favorites',import:'Import',starter:'Refresh library',
    cardSize:'Thumbnail size',list:'List',grid:'Grid',cancel:'Cancel',empty:'No matching assets',loading:'Loading assets…',working:'Processing assets…',
    'material':'Materials','smart-material':'Smart materials','smart-mask':'Smart masks',brush:'Brushes',mask:'Masks',alpha:'Alphas',texture:'Textures',
    environment:'Environments',unavailable:'Unavailable',storage:'Storage',source:'Source',license:'License',author:'Author',name:'Name',tags:'Tags',
    type:'Type',categoryName:'Category',library:'Local library',linked:'Linked file',close:'Close',apply:'Apply',export:'Export',
    remove:'Remove',relink:'Relink',favorite:'Favorite',saved:'Saved',duplicate:'Asset already exists',missing:'Linked file is missing',
    changed:'Linked file has changed',ready:'Ready',target:'Select a compatible layer',texturePending:'Texture maps are available in the preview and asset file',
    unready:'This asset could not be loaded',error:'Asset operation failed',cancelled:'Asset operation cancelled',relinkTip:'Choose a file with identical content'},
  ru:{all:'Все ресурсы',search:'Поиск ресурсов',category:'Категории',tag:'Все теги',favorites:'Избранное',import:'Импорт',starter:'Обновить библиотеку',
    cardSize:'Размер миниатюр',list:'Список',grid:'Сетка',cancel:'Отмена',empty:'Ресурсы не найдены',loading:'Загрузка ресурсов…',working:'Обработка ресурсов…',
    'material':'Материалы','smart-material':'Умные материалы','smart-mask':'Умные маски',brush:'Кисти',mask:'Маски',alpha:'Альфа-кисти',texture:'Текстуры',
    environment:'Окружения',unavailable:'Недоступно',storage:'Хранение',source:'Источник',license:'Лицензия',author:'Автор',name:'Название',tags:'Теги',
    type:'Тип',categoryName:'Категория',library:'Локальная библиотека',linked:'Связанный файл',close:'Закрыть',apply:'Применить',export:'Экспорт',
    remove:'Удалить',relink:'Восстановить связь',favorite:'В избранное',saved:'Сохранено',duplicate:'Ресурс уже есть',missing:'Связанный файл отсутствует',
    changed:'Связанный файл изменился',ready:'Готово',target:'Выберите подходящий слой',texturePending:'Текстуры видны в превью и сохранены в файле ресурса',
    unready:'Ресурс недоступен',error:'Операция с ресурсом не выполнена',cancelled:'Операция с ресурсом отменена',relinkTip:'Выберите файл с тем же содержимым'}
};

function el(tag,attrs={},label='') {
  const node=document.createElement(tag);
  for(const [key,value] of Object.entries(attrs)) node.setAttribute(key,value);
  node.textContent=label;
  return node;
}

function option(value,label,disabled=false) {
  const node=el('option',{value},label);
  node.disabled=disabled;
  return node;
}

function fillSelect(select,entries,selected) {
  select.replaceChildren(...entries);
  select.value=selected;
  if(select.selectedIndex<0) select.selectedIndex=0;
}

function button(label,action) {
  const control=el('button',{type:'button'},label);
  control.addEventListener('click',action);
  return control;
}

export function createAssetPane({api,locale=()=> 'ru',getTarget=()=>null,onApplied=()=>{}}) {
  let mountState=null,observer=null,revision=0,view='grid',size=72,busy=false,applying=false,status='';
  const cache=new Map(),inflight=new Map();let thumbRunning=0;const thumbQueue=[];
  let leaving=false;
  function stopThumbs(){leaving=true;revision++;observer?.disconnect();for(const job of thumbQueue.splice(0))job.resolve(null);}
  // pagehide runs during actual unload, not a close attempt cancelled by the user.
  window.addEventListener('pagehide',stopThumbs,{once:true});
  function pumpThumbs(){while(!leaving&&thumbRunning<2&&thumbQueue.length){const job=thumbQueue.shift();if(!job.img.isConnected){job.resolve(null);continue;}thumbRunning++;Promise.resolve().then(()=>leaving||!job.img.isConnected?null:api.assetThumbnail(job.id)).then(job.resolve,job.reject).finally(()=>{thumbRunning--;pumpThumbs();});}}
  const filters={query:'',type:'material',category:null,tag:null,favorites:false};
  const t=key=>(words[locale()]??words.en)[key]??key;

  function show(message) {
    status=message;
    if(mountState) mountState.status.textContent=message;
  }

  function report(error) {
    const message=String(error?.message??error);
    if(message.includes('PBR_PACK_MISSING')) show(locale()==='ru'?'Библиотека материалов недоступна. Проверьте установку Patina.':'The material library is unavailable. Check your Patina installation.');
    else if(message.includes('ASSET_CANCELLED')) show(t('cancelled'));
    else if(message.includes('ASSET_TEXTURE_NOT_READY')) show(t('texturePending'));
    else if(message.includes('GENERATOR_BAKE_REQUIRED')) show(locale()==='ru'?'Сначала запеките нужную карту для выбранного набора текстур.':'Bake the required mesh map for the selected texture set first.');
    else if(message.includes('FILE_TOO_LARGE')) show(locale()==='ru'?'Достигнут лимит размера проекта. Уменьшите разрешение или число текстурных слоёв.':'Project size limit reached. Lower the resolution or reduce the number of textured layers.');
    else if(message.includes('BRUSH_RESOLUTION')) show(locale()==='ru'?'Превышен бюджет пространственных текстур. Уменьшите разрешение или число пространственных наборов.':'Spatial texture budget exceeded. Reduce the resolution or number of spatial texture sets.');
    else if(message.includes('ASSET_BUSY')) show(locale()==='ru'?'Дождитесь завершения текущей операции.':'Wait for the current operation to finish.');
    else if(message.includes('ASSET_TARGET_CHANGED')) show(t('target'));
    else show(t('error')+(message.match(/\b(?:ASSET|INVALID|FILE)_[A-Z_]+\b/)?.[0]?' · '+message.match(/\b(?:ASSET|INVALID|FILE)_[A-Z_]+\b/)[0]:''));
  }

  function busyState() {
    if(!mountState) return;
    for(const control of [mountState.importButton,mountState.seedButton]) control.disabled=busy||applying;
    mountState.cancelButton.hidden=!busy&&!applying;
  }

  async function run(work,{loading=false,refresh=false}={}) {
    if(loading) {
      if(busy||applying) return;
      busy=true;busyState();show(t('working'));
    }
    try {
      const result=await work();
      if(loading&&Number.isInteger(result?.installed)) show((locale()==='ru'?'Установлено: ':'Installed: ')+result.installed+' / '+(locale()==='ru'?'уже есть: ':'existing: ')+result.duplicates);
      else if(loading) show(result?.duplicate?t('duplicate'):result===null?'':t('saved'));
      if(refresh) await update();
      return result;
    } catch(error) {report(error);}
    finally {if(loading) {busy=false;busyState();}}
  }

  async function apply(id,target) {
    if(!target) {show(t('target'));return;}
    if(applying||busy)return;applying=true;busyState();show(t('working'));
    try{const result=await api.assetApply(id,target);if(result){onApplied(result);show(t('ready'));}else show(t('cancelled'));}catch(e){report(e);}finally{applying=false;busyState();}
  }

  function closeDialog(dialog) {
    dialog.close();
    dialog.remove();
  }

  function modal(title) {
    const dialog=el('dialog',{class:'asset-dialog','aria-label':title});
    const body=el('div',{class:'dialogbody'}),foot=el('div',{class:'dialogfoot'});
    const close=button(t('close'),()=>closeDialog(dialog));
    dialog.append(el('div',{class:'dialoghead'},title),body,foot);
    foot.append(close);
    dialog.addEventListener('cancel',()=>dialog.remove());
    mountState.host.append(dialog);
    dialog.showModal();
    return {dialog,body,foot};
  }

  function field(body,label,input) {
    const row=el('label',{class:'asset-field'});
    row.append(el('span',{},label),input);body.append(row);
    return input;
  }

  function openImport() {
    const {dialog,body,foot}=modal(t('import'));
    const type=field(body,t('type'),el('select'));
    fillSelect(type,available.map(key=>option(key,t(key))),filters.type??'texture');
    const mode=field(body,t('storage'),el('select'));
    fillSelect(mode,[option('library',t('library')),option('linked',t('linked'))],'library');
    const name=field(body,t('name'),el('input',{maxlength:120}));
    const category=field(body,t('categoryName'),el('input',{maxlength:60}));
    const tags=field(body,t('tags'),el('input',{maxlength:240}));
    const author=field(body,t('author'),el('input',{maxlength:160}));
    const source=field(body,t('source'),el('input',{maxlength:1024,required:''}));
    const license=field(body,t('license'),el('input',{maxlength:160,required:''}));
    const attribution=()=>{
      const needsFileMetadata=['texture','alpha','environment'].includes(type.value);
      for(const input of [author,source,license]) input.closest('label').hidden=!needsFileMetadata;
    };
    type.addEventListener('change',attribution);attribution();
    foot.append(button(t('import'),()=>{
      const fileMetadata=['texture','alpha','environment'].includes(type.value);
      if(fileMetadata&&(!source.reportValidity()||!license.reportValidity())) return;
      const options={type:type.value,mode:mode.value,category:category.value.trim()};
      if(name.value.trim()) options.name=name.value.trim();
      if(tags.value.trim()) options.tags=tags.value.split(',').map(tag=>tag.trim()).filter(Boolean);
      if(fileMetadata) options.provenance={author:author.value.trim(),source:source.value.trim(),license:license.value.trim()};
      closeDialog(dialog);
      void run(()=>api.assetImport(options),{loading:true,refresh:true});
    }));
  }

  function details(asset) {
    const {dialog,body,foot}=modal(asset.name);
    const facts=el('dl',{class:'asset-facts'});
    const data={type:t(asset.type),storage:t(asset.mode),categoryName:asset.category,tags:asset.tags.join(', '),...asset.provenance};
    for(const [key,value] of Object.entries(data)) if(value) facts.append(el('dt',{},t(key)),el('dd',{},value));
    body.append(facts);
    const note=el('p',{class:'notice',role:'status'},t('loading'));body.append(note);
    const applyButton=button(t('apply'),()=>{closeDialog(dialog);void apply(asset.id,getTarget(asset.type));});
    const exportButton=button(t('export'),()=>void run(()=>api.assetExport(asset.id)));
    applyButton.disabled=exportButton.disabled=true;
    if(available.includes(asset.type)) foot.append(applyButton);
    foot.append(exportButton);
    if(!asset.builtIn) foot.append(button(t('remove'),()=>{closeDialog(dialog);void run(()=>api.assetRemove(asset.id),{refresh:true});}));
    if(asset.mode==='linked') {
      const repair=button(t('relink'),()=>{closeDialog(dialog);void run(()=>api.assetRelink(asset.id),{refresh:true});});
      repair.title=t('relinkTip');foot.append(repair);
    }
    void api.assetStatus(asset.id).then(({status,canApply})=>{
      if(!dialog.isConnected) return;
      exportButton.disabled=status!=='ready';
      applyButton.disabled=!canApply||!getTarget(asset.type);
      if(status!=='ready') note.textContent=t(status);
      else if(asset.type==='material'&&!canApply) note.textContent=t('texturePending');
      else if(!getTarget(asset.type)) note.textContent=t('target');
      else note.textContent=t('ready');
    }).catch(error=>{note.textContent=t('unready');report(error);});
  }

  function thumb(url) {
    return typeof url==='string'&&url.startsWith('data:image/png;base64,')&&url.length<=700000;
  }

  function loadThumbnail(img) {
    if(leaving)return;
    const id=img.dataset.assetThumb;
    if(cache.has(id)) {img.src=cache.get(id);return;}
    let pending=inflight.get(id);if(!pending){const job={id,img};const promise=new Promise((resolve,reject)=>{Object.assign(job,{resolve,reject});thumbQueue.push(job);}).finally(()=>inflight.delete(id));pending={job,promise};inflight.set(id,pending);pumpThumbs();}else pending.job.img=img;
    void pending.promise.then(url=>{
      if(!thumb(url)) return;
      if(cache.size>=256) cache.delete(cache.keys().next().value);
      cache.set(id,url);
      if(img.isConnected) img.src=url;
    }).catch(()=>{});
  }

  function card(asset) {
    const item=el('article',{class:'asset-card',role:'listitem'});
    const preview=button(asset.name,()=>details(asset));
    preview.className='asset-preview';preview.textContent='';preview.title=asset.name;
    const image=el('img',{alt:'',decoding:'async','data-asset-thumb':asset.id});
    preview.append(image,el('span',{},asset.name));
    if(['material','texture','smart-material','smart-mask'].includes(asset.type)) {
      preview.draggable=true;
      preview.addEventListener('dragstart',event=>{
        event.dataTransfer.setData(dragFormat,asset.id);event.dataTransfer.setData('text/x-patina-asset-type',asset.type);
        event.dataTransfer.effectAllowed='copy';
      });
    }
    preview.addEventListener('contextmenu',event=>{event.preventDefault();details(asset);});
    const favorite=button(asset.favorite?'★':'☆',()=>void run(()=>api.assetEdit(asset.id,{favorite:!asset.favorite}),{refresh:true}));
    favorite.setAttribute('aria-pressed',String(asset.favorite));favorite.setAttribute('aria-label',t('favorite'));favorite.className='asset-favorite';
    item.append(preview,favorite);
    return item;
  }

  async function update() {
    const current=mountState;
    if(!current||leaving) return;
    const call=++revision;
    try {
      const [all,results]=await Promise.all([api.assetsList(),api.assetsList(filters)]);
      if(call!==revision||mountState!==current) return;
      const relevant=filters.type?all.filter(a=>a.type===filters.type):all;
      const categories=[...new Set(relevant.map(asset=>asset.category).filter(Boolean))].sort();
      const tags=[...new Set(relevant.flatMap(asset=>asset.tags))].sort();
      fillSelect(current.categories,[option('',t('category')),...categories.map(category=>option(category,category))],filters.category??'');
      fillSelect(current.tags,[option('',t('tag')),...tags.map(tag=>option(tag,tag))],filters.tag??'');
      current.list.replaceChildren(...results.map(card));
      if(!results.length) current.list.append(el('p',{class:'notice'},t('empty')));
      observer?.disconnect();
      observer=new IntersectionObserver(items=>items.forEach(({target,isIntersecting})=>{
        if(isIntersecting) {observer.unobserve(target);loadThumbnail(target);}
      }),{root:current.host});
      for(const image of current.list.querySelectorAll('img')) observer.observe(image);
    } catch(error) {if(call===revision&&current===mountState) report(error);}
  }

  function mount(host) {
    observer?.disconnect();
    mountState=null;
    if(!host||!api||leaving) return;
    host.classList.add('asset-pane');
    const controls=el('div',{class:'asset-controls'});
    const search=el('input',{type:'search',maxlength:120,placeholder:t('search'),'aria-label':t('search')});search.value=filters.query;
    const type=el('select',{'aria-label':t('type')});
    fillSelect(type,[option('',t('all')),...available.map(key=>option(key,t(key))),
      ...deferred.map(key=>option(key,t(key)+' · '+t('unavailable'),true))],filters.type??'');
    const categories=el('select',{'aria-label':t('category')}),tags=el('select',{'aria-label':t('tag')});
    const importButton=button(t('import'),openImport);
    const seedButton=button(t('starter'),()=>void run(()=>api.assetSeed(),{refresh:true}));
    const cancelButton=button(t('cancel'),()=>void run(()=>api.assetCancel()));
    const favorites=button(t('favorites'),()=>{
      filters.favorites=!filters.favorites;
      favorites.setAttribute('aria-pressed',String(filters.favorites));void update();
    });
    favorites.setAttribute('aria-pressed',String(filters.favorites));
    const switchView=button(t(view==='grid'?'list':'grid'),()=>{
      view=view==='grid'?'list':'grid';list.dataset.view=view;switchView.textContent=t(view==='grid'?'list':'grid');
    });
    const scale=el('input',{type:'range',min:64,max:88,step:8,'aria-label':t('cardSize')});scale.value=size;
    const list=el('div',{class:'asset-results',role:'list','data-view':view});list.style.setProperty('--asset-thumbnail',size+'px');
    scale.addEventListener('input',()=>{size=Number(scale.value);list.style.setProperty('--asset-thumbnail',size+'px');});
    search.addEventListener('input',()=>{filters.query=search.value.trim();void update();});
    for(const [control,key] of [[type,'type'],[categories,'category'],[tags,'tag']]) {
      control.addEventListener('change',()=>{filters[key]=control.value||null;if(key==='type'){filters.category=null;filters.tag=null;}void update();});
    }
    const notice=el('p',{class:'asset-notice',role:'status'},status);
    controls.append(search,type,categories,tags,favorites,switchView,scale,importButton,seedButton,cancelButton);
    host.replaceChildren(controls,notice,list);
    mountState={host,categories,tags,list,importButton,seedButton,cancelButton,status:notice};
    busyState();void update();
  }

  function bindDrop(root,getDropTarget) {
    root.addEventListener('dragover',event=>{
      if(event.dataTransfer?.types.includes(dragFormat)&&getDropTarget(event.target,'smart-material')) {
        event.preventDefault();event.dataTransfer.dropEffect='copy';
      }
    });
    root.addEventListener('drop',event=>{
      const id=event.dataTransfer?.getData(dragFormat);
      if(!id||!/^[a-f0-9]{64}$/.test(id)) return;
      event.preventDefault();
      void apply(id,getDropTarget(event.target,event.dataTransfer.getData('text/x-patina-asset-type')||'material'));
    });
  }

  return {mount,bindDrop};
}
