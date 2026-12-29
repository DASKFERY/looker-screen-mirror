const columns = {B:2,C:3,D:4,E:5,L:12};
function check(ok, code) { if (!ok) throw code; }
function normalize(s) {
  check(typeof s === 'string', 'NAME');
  const key = s.normalize('NFKC').replace(/[ـً-ْ\u200b-\u200f]/g,'')
    .replace(/[أإآ]/g,'ا').trim().replace(/\s+/g,' ')
    .replace(/^بلدية (?:محافظة |مركز )?/, '');
  check(key.length, 'NAME');
  return key;
}
function amount(value) {
  if (typeof value === 'string' && /^[0-9٠-٩]+$/.test(value.trim()))
    value = Number(value.trim().replace(/[٠-٩]/g, x=>x.charCodeAt(0)-1632));
  check(Number.isSafeInteger(value) && value >= 0, 'VALUE');
  return value;
}
function plan(body, config, grid) {
  const {fields,entities,nameKey} = config;
  check(fields && nameKey && entities?.length === 32 &&
    new Set(Object.keys(columns).map(c=>fields[c])).size === 5 &&
    Object.keys(columns).every(c=>typeof fields[c] === 'string' && fields[c]), 'CONFIG');
  const names = new Map(), positions = new Set();
  for (const item of entities) {
    const r = item.row;
    check(Number.isInteger(r) && r >= 2 && r <= 33 && !positions.has(r)
      && typeof item.sub === 'boolean', 'CONFIG');
    positions.add(r);
    check(normalize(item.name) === normalize(grid[r-2][0]), 'NAME');
    for (const label of [item.name,...(item.aliases || [])]) {
      const key = normalize(label);
      check(!names.has(key) || names.get(key) === item, 'DUPLICATE');
      names.set(key,item);
    }
  }
  const seen = new Set(), writes = [], sums = new Map();
  for (const record of body.rows) {
    const item = names.get(normalize(record[nameKey]));
    check(item, 'NAME');
    check(!seen.has(item), 'DUPLICATE');
    seen.add(item);
    for (const [col,index] of Object.entries(columns)) {
      const field = fields[col];
      const skip = item.sub && (col === 'D' || col === 'E');
      if (skip && (record[field] == null || record[field] === '')) continue;
      const value = amount(record[field]);
      sums.set(field,(sums.get(field)||0)+value);
      if (!skip) writes.push({row:item.row,index,value});
    }
  }
  check(seen.size === 32, 'ROW_COUNT');
  check(body.totals && Object.keys(body.totals).length === 5 && sums.size === 5,'TOTALS');
  for (const [key,sum] of sums) check(amount(body.totals[key]) === sum,'TOTALS');
  return writes;
}
function executeReport(body,config,sheet,commit) {
  const range = sheet.getRange(2,1,32,12);
  const before = range.getValues();
  const writes = plan(body,config,before);
  const result = {ok:true,guardVersion:1,date:body.date,totals:body.totals,dryRun:body.dryRun,matchedRows:32};
  if (body.dryRun) return result;
  check(body.date === Utilities.formatDate(new Date(),'Asia/Riyadh','yyyy-MM-dd'),'STALE');
  commit(writes);
  SpreadsheetApp.flush();
  const after = range.getValues();
  for (const w of writes) check(after[w.row-2][w.index-1] === w.value,'VERIFY');
  for (const item of config.entities) {
    const i = item.row-2;
    check(before[i][0] === after[i][0],'VERIFY');
    if (item.sub) for (const j of [3,4]) check(before[i][j] === after[i][j],'VERIFY');
  }
  return {...result,verified:true,updatedRows:32};
}
function doPost(e) {
  let lock;
  const reply = obj=>ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
  try {
    const body = JSON.parse(e.postData.contents);
    const props = PropertiesService.getScriptProperties();
    check(body.token && body.token === props.getProperty('REPORTS_TOKEN'),'UNAUTHORIZED');
    check(body.type === 'reports' && typeof body.dryRun === 'boolean','FORMAT');
    check(Array.isArray(body.rows) && body.rows.length === 32,'ROW_COUNT');
    const config = JSON.parse(props.getProperty('REPORTS_CONFIG') || '{}');
    check(config.fileId && config.sheet,'CONFIG');
    lock = LockService.getScriptLock();
    check(lock.tryLock(10000),'LOCKED');
    const sheet = SpreadsheetApp.openById(config.fileId).getSheetByName(config.sheet);
    check(sheet,'SHEET');
    return reply(executeReport(body,config,sheet,writes=>{
      const requests = writes.map(w=>({updateCells:{
        start:{sheetId:sheet.getSheetId(),rowIndex:w.row-1,columnIndex:w.index-1},
        rows:[{values:[{userEnteredValue:{numberValue:w.value}}]}],fields:'userEnteredValue'
      }}));
      Sheets.Spreadsheets.batchUpdate({requests},config.fileId);
    }));
  } catch (err) {
    const code = 'UNAUTHORIZED FORMAT ROW_COUNT NAME CONFIG DUPLICATE VALUE TOTALS VERIFY LOCKED STALE SHEET'.split(' ').includes(err) ? err : 'SHEET';
    console.warn(code);
    return reply({ok:false,error:code});
  } finally { if (lock && lock.hasLock()) lock.releaseLock(); }
}
