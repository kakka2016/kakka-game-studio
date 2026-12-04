import {test} from 'node:test';
import {webcrypto} from 'node:crypto';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {oldKey,localKey,cacheKey} from '../assets/storage.js';

// ブラウザの表示確認とは別に、実際の画面モジュールのイベントと保存境界を検証する。
class Element {
  style={}; children=[]; listeners={}; dataset={}; attributes={}; value=''; hidden=false; open=false;
  classList={toggle(){}};
  constructor(tag,text=''){this.tagName=tag;this.textContent=text;}
  set innerHTML(value){throw Error('HTML sink must not be used');}
  get textContent(){return this.text + this.children.map(child=>child.textContent).join('');}
  set textContent(value){this.text=String(value ?? '');this.children=[];}
  get options(){return this.children;}
  get childElementCount(){return this.children.length;}
  append(...nodes){this.children.push(...nodes);}
  replaceChildren(...nodes){this.children=[...nodes];this.text='';}
  add(node){this.append(node);}
  setAttribute(key,value){this.attributes[key]=String(value);}
  addEventListener(key,handler){this.listeners[key]=handler;}
  async click(){await (this.onclick || this.listeners.click)?.({target:this,preventDefault(){}});}
  showModal(){this.open=true;}
  close(){this.open=false;}
}
class Storage {
  values=new Map();fail=false;
  getItem(key){return this.values.get(key)??null;}
  setItem(key,value){if(this.fail)throw Error('quota');this.values.set(key,value);}
}
const nodes={};
function setup() {
  Object.defineProperty(globalThis, 'crypto', {configurable:true, value:{getRandomValues:webcrypto.getRandomValues.bind(webcrypto)}});
  const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
  for(const match of html.matchAll(/id="([^"]+)"/g))nodes[match[1]]=new Element('div');
  nodes['font-size'].value='standard';
  const views=['apps','ideas','history'].map(view=>{const node=new Element('button');node.dataset.view=view;return node;});
  globalThis.document={getElementById:id=>nodes[id],createElement:tag=>new Element(tag),querySelectorAll:()=>views,documentElement:new Element('html')};
  globalThis.Option=class extends Element {constructor(text,value){super('option',text);this.value=value;}};
  globalThis.localStorage=new Storage();
  return views;
}
const app=(id,name)=>({id,name,aliases:[],status:'development',summary:'架空の概要',next:'架空の次の作業',revision:1});
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const deep=(node,predicate)=>predicate(node)?node:node.children.map(child=>deep(child,predicate)).find(Boolean);
test('UI entry points preserve migrated notes, refresh public updates, NEW, backup preview, failure recovery and font',async()=>{
  const views=setup();
  const source=[{id:4,name:'架空旧名',status:'企画中',progress:37,summary:'端末の概要',next:'端末の次',memo:'<img src=x onerror=bad()>',tasks:[{text:'端末チェック',done:true}]}];
  localStorage.setItem(oldKey,JSON.stringify(source));
  localStorage.setItem('kakka-studio-seen-v1',JSON.stringify({slimefactory:1,'hanahai-biyori':1}));
  let snapshot={schemaVersion:1,revision:1,updatedAt:'2026-12-01T00:00:00Z',apps:[app('slimefactory','架空工場'),app('hanahai-biyori','架空花牌')],entries:[],changes:[]};
  let failed=false;
  globalThis.fetch=async()=>{if(failed)throw Error('offline');return {ok:true,json:async()=>structuredClone(snapshot)};};
  await import('../assets/studio.js?ui-test=1');await tick();
  assert.equal(nodes.cards.children.length,2);
  assert.match(nodes.cards.textContent,/架空工場/);
  assert.match(nodes.cards.textContent,/<img src=x onerror=bad\(\)>/);
  assert.match(nodes.cards.textContent,/☑ 端末チェック/);
  const savedBefore=localStorage.getItem(localKey);
  snapshot=structuredClone(snapshot);
  snapshot.revision=2;snapshot.apps[0].name='架空工場新版';snapshot.apps[0].revision=2;
  snapshot.apps[1].next='架空のBGM';snapshot.apps[1].revision=2;snapshot.updatedAt='2026-12-02T00:00:00Z';
  await nodes.refresh.click();
  assert.equal(nodes.cards.children.length,2);
  assert.match(nodes.cards.textContent,/架空工場新版/);assert.match(nodes.cards.textContent,/架空のBGM/);
  assert.match(nodes.cards.textContent,/NEW/);assert.equal(localStorage.getItem(localKey),savedBefore);
  failed=true;await nodes.refresh.click();
  assert.match(nodes['update-status'].textContent,/最後に確認できた/);
  assert.match(nodes.cards.textContent,/架空工場新版/);
  failed=false;
  snapshot.entries=[{id:'sound-test',appId:'hanahai-biyori',kind:'tuning',title:'架空の効果音',summary:'調整中',tags:['音'],state:'active',revision:1,createdAt:'2026-12-02T00:00:00Z',updatedAt:'2026-12-02T00:00:00Z'}];
  snapshot.changes=[{id:'change-test',at:'2026-12-02T00:00:00Z',targetIds:['sound-test'],kind:'patch',summary:'架空の効果音を調整',patchHash:'a'.repeat(64)}];
  snapshot.revision=3;
  await nodes.refresh.click();await views[1].click();
  nodes.search.value='効果音';nodes.search.listeners.input();
  assert.equal(nodes.ideas.children.length,1);
  nodes['idea-tag'].value='音';nodes['idea-tag'].listeners.change();
  assert.equal(nodes.ideas.children.length,1);
  await deep(nodes.ideas,node=>node.tagName==='button').click();
  assert.match(nodes['entry-changes'].textContent,/架空の効果音を調整/);
  assert.equal(nodes['entry-history'].open,true);
  await views[2].click();assert.match(nodes.history.textContent,/JST/);
  nodes['font-size'].value='extra';nodes['font-size'].onchange();
  assert.equal(document.documentElement.dataset.font,'extra');
  assert.equal(localStorage.getItem('kakka-studio-font'),'extra');
  await deep(nodes.cards.children[0],node=>node.tagName==='button').click();
  assert.equal(nodes.editor.open,true);
  assert.equal(nodes.memo.value,source[0].memo);
  localStorage.fail=true;
  nodes.memo.value='保存に失敗する変更';
  nodes.form.listeners.submit({preventDefault(){}});
  assert.equal(nodes.editor.open,true);assert.equal(localStorage.getItem(localKey),savedBefore);
  localStorage.fail=false;
  nodes.memo.value='保存に成功する変更';
  nodes.form.listeners.submit({preventDefault(){}});
  assert.equal(nodes.editor.open,false);
  const after=localStorage.getItem(localKey);
  await nodes['import-file'].onchange({target:{files:[{size:10,text:async()=>'{bad'}]}});
  assert.equal(localStorage.getItem(localKey),after);
  await nodes['import-file'].onchange({target:{files:[{size:100,text:async()=>JSON.stringify(source)}]}});
  assert.equal(nodes['backup-preview'].open,true);assert.equal(localStorage.getItem(localKey),after);
  await nodes['confirm-restore'].click();
  assert.equal(JSON.parse(localStorage.getItem(localKey)).cards[0].saved.memo,source[0].memo);
  assert.equal(JSON.parse(localStorage.getItem(cacheKey)).revision,3);
  assert.equal(localStorage.getItem(oldKey),JSON.stringify(source));
  await nodes['add-game'].click();
  nodes.name.value='架空の新規カード';
  nodes.form.listeners.submit({preventDefault(){}});
  assert.equal(nodes.editor.open,false);
  assert.equal(JSON.parse(localStorage.getItem(localKey)).cards.length,2);
});
test('cached snapshot is displayed on first load offline; no cache leaves local notes visible',async()=>{
  setup();
  const snapshot={schemaVersion:1,revision:1,updatedAt:'2026-12-01T00:00:00Z',apps:[app('slimefactory','架空キャッシュ')],entries:[],changes:[]};
  localStorage.setItem(cacheKey,JSON.stringify(snapshot));
  globalThis.fetch=async()=>{throw Error('offline');};
  await import('../assets/studio.js?ui-test=2');await tick();
  assert.match(nodes.cards.textContent,/架空キャッシュ/);
  assert.match(nodes['update-status'].textContent,/最後に確認できた/);
  setup();
  localStorage.setItem(oldKey,JSON.stringify([{id:999,name:'架空端末専用',status:'開発中',progress:0,tasks:[],memo:'端末メモ'}]));
  await import('../assets/studio.js?ui-test=3');await tick();
  assert.match(nodes.cards.textContent,/架空端末専用/);
  assert.match(nodes['update-status'].textContent,/共有データを取得できません/);
});
test('local migration write failure displays original records and leaves v1 only',async()=>{
  setup();
  const value=[{id:4,name:'架空旧名',status:'開発中',progress:37,tasks:[],memo:'大切なメモ'}];
  localStorage.setItem(oldKey,JSON.stringify(value));localStorage.fail=true;
  globalThis.fetch=async()=>{throw Error('offline');};
  await import('../assets/studio.js?ui-test=4');await tick();
  assert.match(nodes.cards.textContent,/大切なメモ/);
  assert.equal(localStorage.getItem(localKey),null);
  assert.equal(localStorage.getItem(oldKey),JSON.stringify(value));
});
