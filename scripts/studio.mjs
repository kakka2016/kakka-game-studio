import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { validateShape, validateSnapshot, validatePublicText, normalize } from '../assets/validation.js';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = filename => JSON.parse(fs.readFileSync(filename, 'utf8'));
export const snapshotSchema = read(path.join(root,'schema/studio.schema.json'));
export const patchSchema = read(path.join(root,'schema/studio-patch.schema.json'));
const canonical = value => Array.isArray(value) ? value.map(canonical) :
  value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key,canonical(value[key])])) : value;
export function patchHash(patch) {
  const operations = patch.operations.map(canonical).sort((a,b) => JSON.stringify(a).localeCompare(JSON.stringify(b),'en'));
  return crypto.createHash('sha256').update(JSON.stringify({schemaVersion:patch.schemaVersion,baseRevision:patch.baseRevision,operations})).digest('hex');
}
const transitions = {
  planning:['development','on_hold','archived'],
  development:['released','on_hold','archived'],
  released:['on_hold','archived'],
  on_hold:['development','archived'],
  archived:[]
};
function same(current, fields) {
  return Object.entries(fields).every(([key,value]) => JSON.stringify(canonical(current[key])) === JSON.stringify(canonical(value)));
}
export function buildPatch(snapshot, patch, now = new Date().toISOString()) {
  validateSnapshot(snapshot, snapshotSchema);
  validateShape(patch, patchSchema);
  validatePublicText(patch);
  const hash = patchHash(patch);
  const touched = new Set();
  const warnings = [];
  const list = patch.operations.map(operation => {
    const isApp = operation.op.endsWith('App');
    const adding = operation.op.startsWith('add');
    const targetId = isApp ? (adding ? operation.app.id : operation.appId) : (adding ? operation.entry.id : operation.entryId);
    const list = isApp ? snapshot.apps : snapshot.entries;
    if (touched.has(targetId)) throw Error('同じ対象を複数回更新できません');
    touched.add(targetId);
    const current = list.find(item => item.id === targetId);
    const fields = adding ? operation[isApp?'app':'entry'] :
      operation.op === 'archiveEntry' ? {state:'archived'} : operation.set;
    if (!adding && !Object.keys(fields).length) throw Error('更新項目が空です');
    if (current && !isApp && current.appId !== operation.appId && !adding) throw Error('対象アプリが一致しません');
    return {operation,isApp,adding,targetId,current,fields,noop:!!current && same(current,fields)};
  });
  // 同一入力や同値への更新は、revision照合より先に判定する。
  if (snapshot.changes.some(change => change.patchHash === hash)) {
    if (!list.every(item => item.noop)) throw Error('適用済み差分と現在値が競合しています');
    return {snapshot,hash,changed:false,warnings};
  }
  if (list.every(item => item.noop)) return {snapshot,hash,changed:false,warnings};
  if (patch.baseRevision !== snapshot.revision) throw Error('基準revisionが競合しています');
  const result = structuredClone(snapshot);
  for (const item of list) {
    const {operation,isApp,adding,targetId,current,fields,noop} = item;
    if (noop) continue;
    if (adding) {
      if (current) throw Error('既存IDへの追加はできません');
      if (fields.revision !== 1) throw Error('新規revisionは1です');
      if (isApp) warnings.push('新規アプリの公開範囲を個人チャットで確認してください');
      const peers = isApp ? result.apps : result.entries.filter(entry => entry.appId === fields.appId);
      if (peers.some(peer => normalize(peer.name ?? peer.title) === normalize(fields.name ?? fields.title))) throw Error('同名候補があります。同一性を確認してください');
      result[isApp?'apps':'entries'].push(structuredClone(fields));
    } else {
      if (!current || current.revision !== operation.expectedRevision) throw Error('対象revisionが競合しています');
      if (isApp && fields.status && fields.status !== current.status && !transitions[current.status].includes(fields.status)) throw Error('状態の後退・再公開は個別確認が必要です');
      if (!isApp && fields.state && current.state === 'archived' && fields.state !== 'archived') throw Error('アーカイブからの復帰は個別確認が必要です');
      if (isApp && fields.name && result.apps.some(app => app.id !== targetId && normalize(app.name) === normalize(fields.name))) throw Error('同名候補があります。同一性を確認してください');
      const target = result[isApp?'apps':'entries'].find(record => record.id === targetId);
      Object.assign(target, fields, {revision:current.revision+1});
      if (!isApp) target.updatedAt = now;
    }
  }
  result.revision++;
  result.updatedAt = now;
  result.changes.push({id:'change-'+hash.slice(0,32),at:now,targetIds:[...touched].sort(),kind:'patch',summary:list.filter(item=>!item.noop).map(item=>{
    const name=item.current?.name || item.current?.title || item.fields.name || item.fields.title;
    const details=Object.entries(item.fields).filter(([key])=>!['id','revision','createdAt','updatedAt','appId'].includes(key)).map(([key,value])=>key+'='+JSON.stringify(value)).join(' / ');
    return name+'：'+details;
  }).join('、'),patchHash:hash});
  validateSnapshot(result,snapshotSchema);
  return {snapshot:result,hash,changed:true,warnings};
}
export function currentHead(cwd) {
  return execFileSync('git',['rev-parse','HEAD'],{cwd,encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();
}
export function applyFile(filename, patch, options) {
  const source = fs.readFileSync(filename,'utf8');
  if (currentHead(options.cwd) !== options.head) throw Error('HEADが競合しています');
  const result = buildPatch(JSON.parse(source),patch);
  if (result.hash !== options.hash) throw Error('承認ハッシュが一致しません');
  if (!result.changed) return result;
  const lock = filename + '.lock';
  const temp = filename + '.' + crypto.randomUUID() + '.tmp';
  const lockFd = fs.openSync(lock,'wx',0o600);
  try {
    fs.writeFileSync(temp,JSON.stringify(result.snapshot,null,2)+'\n',{flag:'wx'});
    const fd=fs.openSync(temp,'r');
    try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    if (fs.readFileSync(filename,'utf8') !== source || currentHead(options.cwd) !== options.head) throw Error('適用直前に更新を検出しました');
    fs.renameSync(temp,filename);
  } finally {
    fs.closeSync(lockFd);
    fs.rmSync(temp,{force:true});
    fs.rmSync(lock,{force:true});
  }
  return result;
}
function cli() {
  const [command, patchFile, ...args] = process.argv.slice(2);
  const filename = path.join(root,'data/studio.json');
  if (command === 'validate') {
    if (patchFile || args.length) throw Error('validateに引数は不要です');
    validateSnapshot(read(filename),snapshotSchema);
    console.log('公開スナップショットの検証成功');
    return;
  }
  if (!['dry-run','apply'].includes(command) || !patchFile) throw Error('validate / dry-run 差分.json / apply 差分.json --expected-head SHA --approved-hash HASH');
  const patch = read(path.resolve(patchFile));
  const head=currentHead(root);
  const original=read(filename);
  let result=buildPatch(original,patch);
  if (command === 'dry-run' && args.length) throw Error('未定義の引数です');
  if (command === 'apply') {
    if (args.length !== 4 || args[0] !== '--expected-head' || args[2] !== '--approved-hash') throw Error('HEADと承認ハッシュが必要です');
    result=applyFile(filename,patch,{cwd:root,head:args[1],hash:args[3]});
  }
  // 検証済みの公開値だけを出力する。入力ファイルパスや例外の原文は出さない。
  console.log(JSON.stringify({changed:result.changed,head,hash:result.hash,warnings:result.warnings,differences:result.changed ? patch.operations.map(operation=>{
      const isApp=operation.op.endsWith('App');
      const id=operation.app?.id || operation.entry?.id || operation.entryId || operation.appId;
      return {op:operation.op,id,before:original[isApp?'apps':'entries'].find(item=>item.id===id) ?? null,after:result.snapshot[isApp?'apps':'entries'].find(item=>item.id===id)};
    }) : [],
    revision:result.snapshot.revision},null,2));
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { cli(); } catch(error) {
    const safe = error instanceof SyntaxError || error.code ? '入力・ファイル処理に失敗しました' : error.message;
    console.error(safe);
    process.exitCode=1;
  }
}
