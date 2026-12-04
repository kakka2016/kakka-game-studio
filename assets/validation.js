export function validateShape(value, schema, path = '$') {
  const fail = message => { throw new Error(path + ' ' + message); };
  if (schema.oneOf) {
    const matches = schema.oneOf.filter(candidate => {
      try { validateShape(value, candidate, path); return true; } catch { return false; }
    });
    if (matches.length !== 1) fail('許可されていない形式です');
    return;
  }
  if ('const' in schema && value !== schema.const) fail('固定値が違います');
  if (schema.enum && !schema.enum.includes(value)) fail('許可されていない値です');
  if (schema.type === 'object') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) fail('オブジェクトが必要です');
    for (const key of schema.required || []) if (!Object.hasOwn(value, key)) fail('必須項目 ' + key);
    for (const key of Object.keys(value)) {
      if (!Object.hasOwn(schema.properties, key)) fail('未定義フィールドを含みます');
      validateShape(value[key], schema.properties[key], path + '.' + key);
    }
  }
  if (schema.type === 'array') {
    if (!Array.isArray(value)) fail('配列が必要です');
    if (value.length < (schema.minItems || 0) || value.length > (schema.maxItems ?? Infinity)) fail('配列の長さが不正です');
    value.forEach((item, index) => validateShape(item, schema.items, path + '[' + index + ']'));
  }
  if (schema.type === 'string') {
    if (typeof value !== 'string') fail('文字列が必要です');
    if (value.length < (schema.minLength || 0) || value.length > (schema.maxLength ?? Infinity)) fail('文字列の長さが不正です');
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) fail('書式が不正です');
    if (schema.format === 'date-time' && (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0,19) !== value.slice(0,19))) fail('UTC日時が必要です');
  }
  if (schema.type === 'integer' && (!Number.isSafeInteger(value) || value < (schema.minimum ?? -Infinity))) fail('整数が必要です');
}

// 公開用の自由文はリンクを含まないプレーンテキストに限定する。
export function validatePublicText(value) {
  if (typeof value === 'string' && /[<>]|(?:https?:|javascript:|data:|file:|www\.)|chatgpt\.com|sk-[a-z0-9_-]{8,}|github_pat_|gh[pousr]_|-----BEGIN|(?:api[_ -]?key|password|secret|token)\s*[:=]|[\w.+-]+@[\w.-]+\.[a-z]{2,}/i.test(value)) {
    throw new Error('公開文面にリンク・HTML・秘密値の疑いがあります（原文は出力しません）');
  }
  if (value && typeof value === 'object') Object.values(value).forEach(validatePublicText);
}

export function validateSnapshot(value, schema) {
  validateShape(value, schema);
  validatePublicText(value);
  const unique = list => {
    if (new Set(list.map(item => item.id)).size !== list.length) throw new Error('IDが重複しています');
  };
  unique([...value.apps, ...value.entries, ...value.changes]);
  const ids = new Set(value.apps.map(app => app.id));
  for (const entry of value.entries) {
    if (!ids.has(entry.appId)) throw new Error('アプリ参照が不正です');
    if (Date.parse(entry.createdAt) > Date.parse(entry.updatedAt) || Date.parse(entry.updatedAt) > Date.parse(value.updatedAt)) throw new Error('項目の日時が不正です');
  }
  const targets = new Set([...ids, ...value.entries.map(entry => entry.id)]);
  for (const change of value.changes) {
    if (change.targetIds.some(id => !targets.has(id)) || Date.parse(change.at) > Date.parse(value.updatedAt)) throw new Error('履歴の参照・日時が不正です');
  }
  if (new Set(value.changes.map(change => change.patchHash)).size !== value.changes.length) throw new Error('適用ハッシュが重複しています');
  return value;
}
export const normalize = value => value.normalize('NFKC').trim().toLocaleLowerCase('ja');
