import {validateSnapshot,normalize} from './validation.js';
import schema from './snapshot-schema.js';
import {localKey,cacheKey,loadLocal,saveLocal,parseBackup,validateLocal,loadSeen,newIds,oldKey} from './storage.js';

const $ = id => document.getElementById(id);
const statusNames = {planning:'企画中',development:'開発中',released:'公開済み',on_hold:'保留',archived:'アーカイブ'};
const kinds = {idea:'アイデア',planned:'予定',tuning:'調整中',implemented:'実装済み',issue:'課題'};
const stateNames = {active:'進行中',resolved:'解決済み',archived:'アーカイブ'};
const icons = {'night-block':'🌙','slime-sort':'🧪',lumina:'🧩',slimefactory:'🏭','hanahai-biyori':'🌸','hiyori-stock-lab':'📈',cranelab:'🏗️'};
const date = text => new Date(text).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo',hour12:false}) + ' JST';
let local = {version:2,cards:[]}, storageReady = true, shared = null, refreshNumber = 0;
let updated = new Set(), showHidden = false, editing, taskDraft = [], pendingBackup;
let previousSeen = {};
try { previousSeen=loadSeen(localStorage); } catch {}
function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}
function action(text, callback, className='secondary') {
  const button=el('button',text,className);
  button.type='button';
  button.addEventListener('click',callback);
  return button;
}
function storageError() {
  $('storage-status').textContent='端末の保存領域を使用できません。既存データを保持しています。バックアップを書き出し、空き容量やブラウザ設定をご確認ください。';
}
try { local=loadLocal(localStorage); } catch {
  storageReady=false;
  try {local=parseBackup(JSON.parse(localStorage.getItem(localKey) || localStorage.getItem(oldKey)));} catch {}
  storageError();
}
function commit(candidate, recovery = false) {
  if (!storageReady && !recovery) { storageError(); return false; }
  try { local=saveLocal(localStorage,candidate); storageReady=true; return true; } catch { storageError(); return false; }
}
function markNew(node,id) {
  if (updated.has(id)) node.append(el('span','NEW','new-mark'));
}
function localDetails(card,app) {
  const details=el('details');
  const summary=el('summary','端末に保存した内容');
  details.append(summary);
  if (card) {
    const saved=card.saved;
    details.append(el('p',saved.name + ' / ' + saved.status),el('p','自己申告の進捗 ' + saved.progress + '%'));
    for (const [label,key] of [['概要','summary'],['次にやること','next'],['メモ','memo']]) {
      if (saved[key]) details.append(el('p',label + '：' + saved[key]));
    }
    const tasks=el('ul');
    saved.tasks.forEach(task=>tasks.append(el('li',(task.done?'☑ ':'☐ ')+task.text)));
    details.append(tasks);
  } else details.append(el('p','端末のメモはまだありません。'));
  details.append(action('メモ・作業を編集',()=>openEditor(card,app)));
  return details;
}
function renderApps() {
  const cards=$('cards');
  cards.replaceChildren();
  const filter=$('app-filter').value;
  const records=(shared?.apps || []).map(app=>({app,card:local.cards.find(card=>card.appId===app.id)}));
  const linkedIds=new Set((shared?.apps || []).map(app=>app.id));
  local.cards.filter(card=>!card.appId || !linkedIds.has(card.appId)).forEach(card=>records.push({app:null,card}));
  for (const {app,card} of records) {
    if (card?.hidden && !showHidden) continue;
    const value=app || card.saved;
    const status=app?.status || Object.keys(statusNames).find(key=>statusNames[key]===value.status);
    if (filter && filter!==status) continue;
    const node=el('article',undefined,'card');
    node.dataset.color=status==='released'?'cyan':status==='development'?'blue':'purple';
    const top=el('div',undefined,'card-top');
    const icon=el('span',icons[app?.id] || '🎮','game-icon');
    icon.setAttribute('aria-hidden','true');
    top.append(icon,el('span',app?statusNames[status]:value.status,'tag'));
    if (app) markNew(top,app.id);
    node.append(top,el('h3',value.name),el('p',value.summary,'summary'));
    if (app) node.append(el('p','共有の最新状況','note'));
    const next=el('div',undefined,'next');
    next.append(el('span','次にやること'),el('p',value.next || '未設定'));
    node.append(next);
    if (card) {
      const progress=el('div',undefined,'progress-label');
      progress.append(el('span','端末の自己申告進捗'),el('strong',card.saved.progress+'%'));
      const bar=el('div',undefined,'progress');
      bar.setAttribute('role','progressbar');
      bar.setAttribute('aria-label','端末の自己申告進捗');
      bar.setAttribute('aria-valuemin','0');bar.setAttribute('aria-valuemax','100');
      bar.setAttribute('aria-valuenow',card.saved.progress);
      const fill=el('div',undefined,'fill');fill.style.width=card.saved.progress+'%';bar.append(fill);
      node.append(progress,bar);
    }
    node.append(localDetails(card,app));
    if (card?.hidden) node.append(action('この端末で再表示',()=>{
      const copy=structuredClone(local);copy.cards.find(item=>item.id===card.id).hidden=false;
      if(commit(copy)) render();
    }));
    cards.append(node);
  }
  if (!cards.childElementCount) cards.append(el('p',shared?'この条件のゲームはありません。':'共有データを取得できると、ここに共有カードが表示されます。','empty'));
  $('show-hidden').textContent=showHidden?'非表示カードを隠す':'端末で非表示にしたカードを表示';
}
function matchingEntries() {
  const query=normalize($('search').value);
  return (shared?.entries || []).filter(entry=>{
    const app=shared.apps.find(app=>app.id===entry.appId);
    return (!$('idea-app').value || entry.appId===$('idea-app').value) &&
      (!$('idea-kind').value || entry.kind===$('idea-kind').value) &&
      (!$('idea-tag').value || entry.tags.includes($('idea-tag').value)) &&
      (!$('idea-state').value || entry.state===$('idea-state').value) &&
      normalize([app.name,...app.aliases,entry.title,entry.summary,...entry.tags].join(' ')).includes(query);
  });
}
function renderIdeas() {
  $('ideas').replaceChildren();
  for (const entry of matchingEntries()) {
    const card=el('article',undefined,'card');
    const heading=el('h3',entry.title);markNew(heading,entry.id);
    card.append(heading,el('p',shared.apps.find(app=>app.id===entry.appId).name,'note'),el('p',kinds[entry.kind]+' / '+stateNames[entry.state],'tag'),el('p',entry.summary),el('p',entry.tags.join(' ・ '),'note'),
      action('この項目の履歴',()=>{
        renderHistory($('entry-changes'),entry.id);
        $('entry-history').showModal();
      }));
    $('ideas').append(card);
  }
  if (!$('ideas').childElementCount) $('ideas').append(el('p','該当する公開項目はありません。','empty'));
}
function renderHistory(container,targetId) {
  container.replaceChildren();
  const changes=(shared?.changes || []).filter(change=>!targetId || change.targetIds.includes(targetId)).toSorted((a,b)=>b.at.localeCompare(a.at));
  for(const change of changes) {
    const card=el('article',undefined,'history-item');
    const names=change.targetIds.map(id=>shared.apps.find(app=>app.id===id)?.name || shared.entries.find(entry=>entry.id===id)?.title || id);
    card.append(el('time',date(change.at)),el('h3',names.join(' / ')),el('p',change.summary));
    container.append(card);
  }
  if(!changes.length) container.append(el('p','データ分離後の更新履歴はまだありません。','empty'));
}
function render() {
  $('stats').replaceChildren();
  const apps=shared?.apps || [];
  for(const [label,value] of [['共有アプリ',apps.length],['公開済み',apps.filter(app=>app.status==='released').length],['端末内カード',local.cards.length]]) {
    const node=el('div',undefined,'stat');node.append(el('small',label),el('b',value));$('stats').append(node);
  }
  renderApps();renderIdeas();renderHistory($('history'));
}
function options(select,values) {
  const selected=select.value;
  select.replaceChildren(new Option('すべて',''));
  values.forEach(([value,label])=>select.add(new Option(label,value)));
  if([...select.options].some(option=>option.value===selected))select.value=selected;
}
async function refresh() {
  const number=++refreshNumber;
  $('update-status').textContent='共有データを確認中…';
  try {
    if(!shared) {
      try { shared=validateSnapshot(JSON.parse(localStorage.getItem(cacheKey)),schema); } catch {}
    }
    const response=await fetch('./data/studio.json',{cache:'no-store'});
    if(!response.ok)throw Error();
    const incoming=validateSnapshot(await response.json(),schema);
    if(number!==refreshNumber)return;
    if(shared && incoming.revision<shared.revision)throw Error('古い配信');
    if(shared && incoming.revision===shared.revision && JSON.stringify(incoming)!==JSON.stringify(shared))throw Error('同一revisionの競合');
    shared=incoming;
    $('update-status').textContent='最新データ確認済み / 最終データ更新 '+date(shared.updatedAt)+' / revision '+shared.revision;
    try { localStorage.setItem(cacheKey,JSON.stringify(shared)); } catch {storageError();}
  } catch {
    if(number!==refreshNumber)return;
    $('update-status').textContent=shared?'取得に失敗しました。最後に確認できたデータを表示中 / '+date(shared.updatedAt)+' / revision '+shared.revision:'共有データを取得できません。接続を確認して再確認してください。';
  }
  if(shared) {
    updated=newIds(shared,previousSeen);
    try {localStorage.setItem('kakka-studio-seen-v1',JSON.stringify(Object.fromEntries([...shared.apps,...shared.entries].map(item=>[item.id,item.revision]))));}catch{storageError();}
    options($('idea-app'),shared.apps.map(app=>[app.id,app.name]));
    options($('idea-tag'),[...new Set(shared.entries.flatMap(entry=>entry.tags))].sort().map(tag=>[tag,tag]));
  }
  render();
}
function localCardId() {
  // Wi-Fi経由のHTTPではrandomUUIDが提供されないためgetRandomValuesを使う。
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return 'local-' + Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}
function openEditor(card,app) {
  editing=card?.id || null;
  const saved=card?.saved || {id:Date.now(),name:app?.name || '',status:statusNames[app?.status] || '企画中',progress:0,summary:app?.summary || '',next:app?.next || '',memo:'',tasks:[]};
  $('form').dataset.appId=app?.id || card?.appId || '';
  $('form').dataset.numericId=saved.id;
  for(const field of ['name','status','progress','summary','next','memo'])$(field).value=saved[field];
  taskDraft=structuredClone(saved.tasks);
  $('new-task').value='';
  $('editor-note').textContent=app?'共有の最新状況はカードに表示されます。ここでの編集はこの端末に保存します。':'この端末だけのゲーム情報です。';
  $('hide-card').hidden=!card && !app;
  drawTasks();$('editor').showModal();
}
function drawTasks() {
  $('tasks').replaceChildren();
  taskDraft.forEach((task,index)=>{
    const row=el('div',undefined,'task'+(task.done?' done':''));
    const input=el('input');input.type='checkbox';input.checked=task.done;input.setAttribute('aria-label',task.text);
    input.addEventListener('change',()=>{taskDraft[index].done=input.checked;row.classList.toggle('done',input.checked);});
    row.append(input,el('span',task.text),action('削除',()=>{taskDraft.splice(index,1);drawTasks();},'danger'));
    $('tasks').append(row);
  });
}
$('form').addEventListener('submit',event=>{
  event.preventDefault();
  const saved={id:Number($('form').dataset.numericId),tasks:structuredClone(taskDraft)};
  for(const field of ['name','status','summary','next','memo'])saved[field]=$(field).value;
  saved.progress=Number($('progress').value);
  const card={id:editing || localCardId(),appId:$('form').dataset.appId || null,hidden:false,saved};
  const copy=structuredClone(local), index=copy.cards.findIndex(item=>item.id===editing);
  if(index<0)copy.cards.push(card);else copy.cards[index]=card;
  if(commit(copy)){$('editor').close();render();$('storage-status').textContent='端末に保存しました。';}
});
$('add-task').onclick=()=>{const text=$('new-task').value.trim();if(text){taskDraft.push({text,done:false});$('new-task').value='';drawTasks();}};
$('new-task').addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();$('add-task').click();}});
$('close-editor').onclick=()=>$('editor').close();
$('add-game').onclick=()=>openEditor(null,null);
$('hide-card').onclick=()=>{
  if(!confirm('この端末で非表示にしますか？共有データはそのままです。'))return;
  const copy=structuredClone(local);
  const existing=copy.cards.find(item=>item.id===editing);
  if(existing)existing.hidden=true;
  else {
    const saved={id:Number($('form').dataset.numericId),tasks:[],progress:0};
    for(const field of ['name','status','summary','next','memo'])saved[field]=$(field).value;
    copy.cards.push({id:localCardId(),appId:$('form').dataset.appId,hidden:true,saved});
  }
  if(commit(copy)){$('editor').close();render();}
};
function exportBackup() {
  // 保存領域が読めない場合、空の状態をバックアップとして出力しない。
  try {
    const value=storageReady?local:parseBackup(JSON.parse(localStorage.getItem(localKey) || localStorage.getItem(oldKey)));
    const blob=new Blob([JSON.stringify(value,null,2)],{type:'application/json'});
    const url=URL.createObjectURL(blob),a=el('a');a.href=url;a.download='kakka-studio-device-backup.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }catch{$('storage-status').textContent='端末データを読み出せません。既存の保存領域はそのままです。';}
}
$('export').onclick=exportBackup;$('export-before').onclick=exportBackup;
$('import').onclick=()=>$('import-file').click();
$('import-file').onchange=async event=>{
  try {
    const file=event.target.files[0];if(!file)return;
    if(file.size>5000000)throw Error();
    pendingBackup=parseBackup(JSON.parse(await file.text()));
    $('backup-summary').textContent='現在 '+local.cards.length+'件 → 復元後 '+pendingBackup.cards.length+'件。メモ・チェックリスト・自己申告進捗を復元します。';
    $('backup-preview').showModal();
  }catch{$('storage-status').textContent='バックアップの形式が不正です。端末データは変更していません。';}
  event.target.value='';
};
$('confirm-restore').onclick=()=>{
  if(!pendingBackup)return;
  if(commit(pendingBackup,true)){pendingBackup=null;$('backup-preview').close();render();}
};
$('cancel-restore').onclick=()=>{pendingBackup=null;$('backup-preview').close();};
$('close-history').onclick=()=>$('entry-history').close();
$('show-hidden').onclick=()=>{showHidden=!showHidden;renderApps();};
$('refresh').onclick=refresh;
$('app-filter').onchange=renderApps;
for(const id of ['search','idea-app','idea-kind','idea-tag','idea-state'])$(id).addEventListener(id==='search'?'input':'change',renderIdeas);
document.querySelectorAll('[data-view]').forEach(button=>button.onclick=()=>{
  document.querySelectorAll('[data-view]').forEach(item=>{item.setAttribute('aria-pressed',item===button);$(item.dataset.view+'-view').hidden=item!==button;});
});
function fontSize(value) {
  if(!['standard','large','extra'].includes(value))value='standard';
  document.documentElement.dataset.font=value;$('font-size').value=value;
}
try {fontSize(localStorage.getItem('kakka-studio-font') || 'standard');}catch{fontSize('standard');}
$('font-size').onchange=()=>{fontSize($('font-size').value);try{localStorage.setItem('kakka-studio-font',$('font-size').value);}catch{storageError();}};
render();
refresh();
