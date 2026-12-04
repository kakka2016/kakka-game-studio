import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {buildPatch,patchHash,applyFile,currentHead,snapshotSchema} from '../scripts/studio.mjs';
import {validateSnapshot,normalize} from '../assets/validation.js';
import {loadLocal,saveLocal,parseBackup,localKey,oldKey,newIds} from '../assets/storage.js';
import browserSchema from '../assets/snapshot-schema.js';

const app = {id:'sample-app',name:'架空ゲーム',aliases:['架空旧名'],status:'development',summary:'試作',next:'確認',revision:1};
const entry={id:'sample-entry',appId:'sample-app',kind:'planned',title:'架空の効果音',summary:'音の調整',tags:['効果音'],state:'active',revision:1,createdAt:'2026-12-01T00:00:00Z',updatedAt:'2026-12-01T00:00:00Z'};
const seed=()=>({schemaVersion:1,revision:1,updatedAt:'2026-12-01T00:00:00Z',apps:[structuredClone(app)],entries:[structuredClone(entry)],changes:[]});
const patch=()=>({schemaVersion:1,baseRevision:1,operations:[{op:'updateEntry',appId:'sample-app',entryId:'sample-entry',expectedRevision:1,set:{kind:'tuning',summary:'立ち上がりを調整中'}}]});
const legacy=(id=4)=>({id,name:'架空旧名',status:'開発中',progress:37,summary:'端末の概要',next:'端末の次',memo:'端末メモ',tasks:[{text:'確認',done:true}]});
class Storage {
  values=new Map(); fail=false;
  getItem(key){return this.values.get(key)??null;}
  setItem(key,value){if(this.fail)throw Error('quota');this.values.set(key,value);}
}
test('strict schemas, IDs, references, timestamps and public text',()=>{
  assert.deepEqual(browserSchema,snapshotSchema);
  for(const mutate of [
    s=>s.privateMemo='private',
    s=>s.apps[0].revision='1',
    s=>s.apps[0].status='unknown',
    s=>s.apps.push(structuredClone(s.apps[0])),
    s=>s.entries[0].appId='absent',
    s=>s.updatedAt='2026-02-31T00:00:00Z',
    s=>s.apps[0].summary='<img src=x onerror=alert(1)>',
    s=>s.apps[0].summary='javascript:alert(1)',
    s=>s.apps[0].summary='https://chatgpt.com/c/dummy',
    s=>s.apps[0].summary='sk-dummysecret000000'
  ]){const s=seed();mutate(s);assert.throws(()=>validateSnapshot(s,snapshotSchema));}
});
test('unknown operations, keys, links, prototype injection and private fields rejected',()=>{
  for(const mutate of [
    p=>p.operations[0].set.memo='private',
    p=>p.operations[0].set.summary='https://example.com',
    p=>p.operations[0].set.summary='<script>bad</script>',
    p=>p.operations[0].op='deleteEntry',
    p=>p.conversationId='private',
    p=>p.operations[0].set=JSON.parse('{"__proto__":{"polluted":true}}')
  ]){const p=patch();mutate(p);assert.throws(()=>buildPatch(seed(),p));}
  assert.equal({}.polluted,undefined);
});
test('same patch twice is no-op, same values before revision and no history growth',()=>{
  const p=patch(), a=buildPatch(seed(),p);
  assert.equal(a.snapshot.entries[0].revision,2);
  assert.equal(a.snapshot.changes.length,1);
  const b=buildPatch(a.snapshot,p);
  assert.equal(b.changed,false);assert.equal(b.snapshot.changes.length,1);
  assert.equal(b.snapshot.updatedAt,a.snapshot.updatedAt);
  const equal=structuredClone(p);equal.baseRevision=999;equal.operations[0].expectedRevision=999;
  assert.equal(buildPatch(a.snapshot,equal).changed,false);
  assert.notEqual(patchHash(p),patchHash({...p,baseRevision:999}));
});
test('stale patches, wrong app and status regressions conflict',()=>{
  const first=patch();first.operations[0].set.summary='別の変更';
  const advanced=buildPatch(seed(),first).snapshot;
  assert.throws(()=>buildPatch(advanced,patch()),/競合/);
  const bad=patch();bad.operations[0].appId='other';
  assert.throws(()=>buildPatch(seed(),bad));
  assert.throws(()=>buildPatch(seed(),{schemaVersion:1,baseRevision:1,operations:[{op:'updateApp',appId:app.id,expectedRevision:1,set:{status:'planning'}}]}),/個別確認/);
});
test('stable entry ID across kind changes and archive, duplicate titles never merge',()=>{
  const a=buildPatch(seed(),patch()).snapshot;
  assert.equal(a.entries.length,1);assert.equal(a.entries[0].id,entry.id);
  const archive={schemaVersion:1,baseRevision:2,operations:[{op:'archiveEntry',appId:app.id,entryId:entry.id,expectedRevision:2}]};
  assert.equal(buildPatch(a,archive).snapshot.entries[0].state,'archived');
  const duplicate=structuredClone(entry);duplicate.id='second-entry';
  assert.throws(()=>buildPatch(seed(),{schemaVersion:1,baseRevision:1,operations:[{op:'addEntry',entry:duplicate}]}),/同名/);
});
test('v1 migration preserves all fields and completion, known IDs map once, unknown IDs stay local',()=>{
  const storage=new Storage();
  const source=[legacy(),legacy(8),legacy(999)];
  storage.setItem(oldKey,JSON.stringify(source));
  const first=loadLocal(storage);
  assert.equal(first.cards[0].appId,'slimefactory');
  assert.equal(first.cards[1].appId,'hanahai-biyori');
  assert.equal(first.cards[2].appId,null);
  assert.deepEqual(first.cards.map(card=>card.saved),source);
  assert.deepEqual(loadLocal(storage),first);
  assert.equal(JSON.parse(storage.getItem(oldKey)).length,3);
  const sharedUpdate=buildPatch(seed(),patch()).snapshot;
  assert.ok(sharedUpdate);assert.deepEqual(loadLocal(storage),first);
});
test('new user, migration quota failure retries, corrupted v2 and backup keep stored bytes',()=>{
  assert.deepEqual(loadLocal(new Storage()),{version:2,cards:[]});
  const storage=new Storage();storage.setItem(oldKey,JSON.stringify([legacy()]));
  const before=storage.getItem(oldKey);storage.fail=true;
  assert.throws(()=>loadLocal(storage));assert.equal(storage.getItem(localKey),null);assert.equal(storage.getItem(oldKey),before);
  storage.fail=false;const migrated=loadLocal(storage);storage.fail=true;
  assert.throws(()=>saveLocal(storage,{version:2,cards:[]}));assert.deepEqual(JSON.parse(storage.getItem(localKey)),migrated);
  for(const invalid of [null,{},[{}],{schemaVersion:1,apps:[]},[{...legacy(),tasks:[{text:'bad',done:'yes'}]}]])assert.throws(()=>parseBackup(invalid));
  storage.fail=false;storage.setItem(localKey,'{bad');
  assert.throws(()=>loadLocal(storage));assert.equal(storage.getItem(localKey),'{bad');
});
test('old backup imported to device only, HTML remains inert text, no public export',()=>{
  const old=legacy();old.memo='<img src=x onerror=alert(1)>';
  const restored=parseBackup([old]);
  assert.equal(restored.cards[0].saved.memo,old.memo);
  assert.equal(restored.version,2);
  assert.throws(()=>validateSnapshot(restored,snapshotSchema));
});
test('NEW compares previous visit, first visit clear, refresh stable; Japanese NFKC search',()=>{
  const s=seed();
  assert.equal(newIds(s,{}).size,0);
  assert.ok(newIds({...s,apps:[{...app,revision:2}]},{'sample-app':1,'sample-entry':1}).has(app.id));
  assert.equal(newIds(s,{'sample-app':1,'sample-entry':1}).size,0);
  assert.ok(normalize(' ＦＸ 効果音 ').includes(normalize('fx')));
  assert.ok(normalize(entry.tags.join(' ')).includes(normalize('効果音')));
});
test('atomic apply checks approval, HEAD, lock, replays and Git restore preserves subsequent changes',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'studio-git-'));
  const git=(...args)=>execFileSync('git',args,{cwd:dir,encoding:'utf8',stdio:['ignore','pipe','ignore']});
  try{
    git('init','-q');git('config','user.email','test@example.invalid');git('config','user.name','Test');
    fs.mkdirSync(path.join(dir,'data'));const filename=path.join(dir,'data/studio.json');
    fs.writeFileSync(filename,JSON.stringify(seed()));git('add','.');git('commit','-qm','seed');
    const p=patch(), head=currentHead(dir), hash=patchHash(p);
    const original=fs.readFileSync(filename,'utf8');
    assert.throws(()=>applyFile(filename,p,{cwd:dir,head:'wrong',hash}));
    assert.throws(()=>applyFile(filename,p,{cwd:dir,head,hash:'wrong'}));
    fs.writeFileSync(filename+'.lock','locked');
    assert.throws(()=>applyFile(filename,p,{cwd:dir,head,hash}));fs.unlinkSync(filename+'.lock');
    assert.equal(fs.readFileSync(filename,'utf8'),original);
    applyFile(filename,p,{cwd:dir,head,hash});
    const once=fs.readFileSync(filename,'utf8');
    applyFile(filename,p,{cwd:dir,head,hash});
    assert.equal(fs.readFileSync(filename,'utf8'),once);
    git('add','.');git('commit','-qm','entry update');const updateCommit=git('rev-parse','HEAD').trim();
    const later={schemaVersion:1,baseRevision:2,operations:[{op:'updateApp',appId:app.id,expectedRevision:1,set:{next:'後続の作業'}}]};
    applyFile(filename,later,{cwd:dir,head:updateCommit,hash:patchHash(later)});
    git('add','.');git('commit','-qm','later change');
    // 訂正PRに相当する後続パッチで誤った項目だけ戻す。
    const correction={schemaVersion:1,baseRevision:3,operations:[{op:'updateEntry',appId:app.id,entryId:entry.id,expectedRevision:2,set:{kind:'planned',summary:entry.summary}}]};
    const device=new Storage();device.setItem(oldKey,JSON.stringify([legacy()]));loadLocal(device);
    const localBytes=device.getItem(localKey);
    applyFile(filename,correction,{cwd:dir,head:currentHead(dir),hash:patchHash(correction)});
    const restored=JSON.parse(fs.readFileSync(filename,'utf8'));
    assert.equal(restored.apps[0].next,'後続の作業');assert.equal(restored.entries[0].summary,entry.summary);
    assert.equal(device.getItem(localKey),localBytes);
    git('add','.');git('commit','-qm','correction');
    assert.equal(git('status','--porcelain').trim(),'');
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('CLI dry-run never writes, invalid input does not echo private values or paths',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'studio-cli-'));
  const root=path.resolve(new URL('..',import.meta.url).pathname);
  const filename=path.join(root,'data/studio.json');
  const before=fs.readFileSync(filename,'utf8');
  const file=path.join(dir,'patch.json');
  try{
    // 本番データと切り離した架空アプリを追加する差分をdry-runだけに渡す。
    const p={schemaVersion:1,baseRevision:JSON.parse(before).revision,operations:[{op:'addApp',app}]};
    fs.writeFileSync(file,JSON.stringify(p));
    const output=execFileSync(process.execPath,[path.join(root,'scripts/studio.mjs'),'dry-run',file],{encoding:'utf8'});
    const report=JSON.parse(output);
    assert.equal(report.changed,true);
    assert.equal(report.differences[0].after.id,'sample-app');
    assert.equal(report.differences[0].before,null);
    assert.equal(fs.readFileSync(filename,'utf8'),before);
    p.operations[0].app.privateMemo='DUMMY_PRIVATE_VALUE';
    fs.writeFileSync(file,JSON.stringify(p));
    try{
      execFileSync(process.execPath,[path.join(root,'scripts/studio.mjs'),'dry-run',file],{encoding:'utf8',stdio:['ignore','pipe','pipe']});
      assert.fail('must reject');
    }catch(error){
      const logs=String(error.stdout)+String(error.stderr);
      assert.doesNotMatch(logs,/DUMMY_PRIVATE_VALUE/);
      assert.doesNotMatch(logs,new RegExp(dir));
    }
    assert.equal(fs.readFileSync(filename,'utf8'),before);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('public fixture has no device fields, all numeric migration identities are distinct',async()=>{
  const {legacyIds}=await import('../assets/migration.js');
  assert.equal(new Set(Object.values(legacyIds)).size,12);
  const root=path.resolve(new URL('..',import.meta.url).pathname);
  const snapshot=JSON.parse(fs.readFileSync(path.join(root,'data/studio.json'),'utf8'));
  validateSnapshot(snapshot,snapshotSchema);
  assert.equal(snapshot.apps.length,12);
  assert.deepEqual(new Set(snapshot.apps.map(app=>app.id)),new Set(Object.values(legacyIds)));
  for(const record of snapshot.apps) {
    for(const key of ['memo','tasks','progress','conversationId','messageId','url'])assert.equal(Object.hasOwn(record,key),false);
  }
  assert.notEqual(legacyIds[5],legacyIds[9]);
});
