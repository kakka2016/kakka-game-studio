import { legacyIds } from './migration.js';
export const oldKey = 'kakka-studio-projects-v1';
export const localKey = 'kakka-studio-projects-v2';
export const cacheKey = 'kakka-studio-shared-cache-v1';
const statuses = ['企画中','開発中','テスト中','審査中','公開済み','保留'];
const fields = ['id','name','status','progress','summary','next','memo','tasks'];

export function validateLegacy(records) {
  if (!Array.isArray(records) || records.length > 2000) throw Error('旧バックアップの一覧が不正です');
  const ids = new Set();
  for (const record of records) {
    if (!record || typeof record !== 'object' || Object.keys(record).some(key => !fields.includes(key))) throw Error('旧バックアップに未定義項目があります');
    if (!Number.isSafeInteger(record.id) || record.id < 1 || ids.has(record.id)) throw Error('旧IDが不正・重複しています');
    ids.add(record.id);
    if (typeof record.name !== 'string' || !record.name.trim() || record.name.length > 100) throw Error('ゲーム名が不正です');
    if (!statuses.includes(record.status) || !Number.isFinite(record.progress) || record.progress < 0 || record.progress > 100) throw Error('状態・進捗が不正です');
    for (const field of ['summary','next','memo']) if (record[field] !== undefined && (typeof record[field] !== 'string' || record[field].length > 20000)) throw Error('端末テキストが不正です');
    if (!Array.isArray(record.tasks) || record.tasks.length > 2000) throw Error('作業一覧が不正です');
    for (const task of record.tasks) if (!task || Object.keys(task).some(key => !['text','done'].includes(key)) || typeof task.text !== 'string' || task.text.length > 20000 || typeof task.done !== 'boolean') throw Error('作業の形式が不正です');
  }
  return records;
}
export function migrate(records) {
  validateLegacy(records);
  return {
    version: 2,
    cards: records.map(record => ({
      id: 'legacy-' + record.id,
      appId: legacyIds[record.id] || null,
      hidden: false,
      saved: { ...record, summary: record.summary ?? '', next: record.next ?? '', memo: record.memo ?? '', tasks: structuredClone(record.tasks) }
    }))
  };
}
export function validateLocal(value) {
  if (!value || value.version !== 2 || !Array.isArray(value.cards) || Object.keys(value).some(key => !['version','cards'].includes(key))) throw Error('端末データの形式が不正です');
  const ids = new Set(), linked = new Set();
  for (const card of value.cards) {
    if (!card || Object.keys(card).some(key => !['id','appId','hidden','saved'].includes(key)) || typeof card.id !== 'string' || !/^[a-z0-9-]{1,100}$/.test(card.id) || ids.has(card.id) || typeof card.hidden !== 'boolean') throw Error('端末カードが不正です');
    ids.add(card.id);
    if (card.appId !== null && (!Object.values(legacyIds).includes(card.appId) && !/^[a-z][a-z0-9-]{0,79}$/.test(card.appId))) throw Error('共有IDが不正です');
    if (card.appId && linked.has(card.appId)) throw Error('共有IDが重複しています');
    if (card.appId) linked.add(card.appId);
    validateLegacy([card.saved]);
  }
  return value;
}
export function parseBackup(value) {
  return Array.isArray(value) ? migrate(value) : validateLocal(value);
}
export function loadLocal(storage) {
  const saved = storage.getItem(localKey);
  if (saved !== null) return validateLocal(JSON.parse(saved));
  const legacy = storage.getItem(oldKey);
  const result = legacy === null ? {version:2,cards:[]} : migrate(JSON.parse(legacy));
  // 成功したv2そのものを移行済みの印にする。旧キーは残す。
  storage.setItem(localKey, JSON.stringify(result));
  return result;
}
export function saveLocal(storage, value) {
  validateLocal(value);
  storage.setItem(localKey, JSON.stringify(value));
  return value;
}
export function loadSeen(storage) {
  try {
    const value = JSON.parse(storage.getItem('kakka-studio-seen-v1'));
    if (value && typeof value === 'object' && !Array.isArray(value) && Object.values(value).every(Number.isSafeInteger)) return value;
  } catch {}
  return {};
}
export function newIds(snapshot, previous) {
  return new Set([...snapshot.apps, ...snapshot.entries].filter(item =>
    Object.hasOwn(previous,item.id) && item.revision > previous[item.id] ||
    Object.keys(previous).length > 0 && !Object.hasOwn(previous,item.id)
  ).map(item => item.id));
}
