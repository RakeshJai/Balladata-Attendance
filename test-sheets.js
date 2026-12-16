const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const test = require('node:test');

async function setup(values) {
  const storage = new Map();
  let connect;
  const ui = { showToast() {}, getInitials: s => s[0], escapeHtml: String };
  const content = { style: { setProperty() {} } };
  const context = vm.createContext({
    window: {}, URL, AppUI: ui, setTimeout() {},
    document: { baseURI: 'https://example.org/', getElementById: () => content },
    localStorage: { getItem: k => storage.get(k), setItem: (k,v) => storage.set(k,v) },
    sessionStorage: { getItem() {}, setItem() {} },
    google: { accounts: { oauth2: { initTokenClient(opts) { connect = opts.callback; return {}; } } } },
    gapi: { load: (_, callback) => callback(), client: {
      init() {}, setToken() {}, sheets: { spreadsheets: { values } }
    } }
  });
  for (const file of ['store','sheets-api','student-mgr','dashboard']) {
    vm.runInContext(fs.readFileSync(__dirname + '/js/' + file + '.js', 'utf8'), context);
  }
  context.window.SheetsAPI.initGoogleAuth();
  await connect({});
  return { ...context.window, content };
}

test('failed and stale roster edits leave the local list intact', async () => {
  let writes = 0;
  const values = {
    get: async () => ({result: {values: [['A']]}}),
    update: async () => { writes++; throw Error('Disconnected'); }
  };
  const {Store, StudentMgr} = await setup(values);
  Store.setStudentsForLevel('Level0', ['A']);
  StudentMgr.init('Level0');
  const input = {value: 'B'};
  assert.equal(await StudentMgr.handleAddStudent(input), false);
  assert.equal(input.value, 'B');
  values.get = async () => ({result: {values: [['A'],['C']]}});
  assert.equal(await StudentMgr.handleAddStudent(input), false);
  assert.equal(writes, 1);
  assert.equal(Store.getStudentsForLevel('Level0').join(), 'A');
});

test('removal only touches its own row and later submissions respect gaps', async () => {
  let rows = [['A'],['B'],['C']];
  let targets;
  const {Store, SheetsAPI} = await setup({
    get: async () => ({result: {values: rows}}),
    update: async ({range,resource}) => {
      assert.equal(range,'Volunteers!A3:C3');
      assert.equal(JSON.stringify(resource.values),'[["","",""]]');
      rows[1] = [];
    },
    append: async () => {},
    batchUpdate: async ({resource}) => { targets = resource.data; }
  });
  await SheetsAPI.editRoster('Volunteers',['A','B','C'],'B',null);
  Store.setStudentsForLevel('Volunteers',['A','C']);
  const result = await SheetsAPI.submitAttendance('Volunteers','2026-12-06',{},'Demo',{C:3,A:0});
  assert.equal(result.syncedWithSheet,true);
  assert.equal(targets[1].range,'Volunteers!B4:C4');
  assert.equal(targets[1].values[0][1],3);
});

test('a failed class update reports that Logs already received the submission', async () => {
  const {Store, SheetsAPI} = await setup({
    get: async () => ({result: {values: [['A']]}}),
    append: async () => {},
    batchUpdate: async () => { throw Error('Class tab unavailable'); }
  });
  Store.setStudentsForLevel('Level0',['A']);
  const result = await SheetsAPI.submitAttendance('Level0','2026-12-06',{A:'Present'},'Demo');
  assert.equal(result.syncedWithSheet,false);
  assert.equal(result.logged,true);
  assert.equal(Store.getLogs().length,1);
});

test('shared reports use latest weekly records and preserve device history on failure', async () => {
  const values = { batchGet: async ({ranges}) => ({result: {valueRanges: ranges.map(range => ({
    values: range.startsWith('Logs') ? [
      [Date.UTC(2026,11,6)/86400000+25569,'Teacher','Remote','Absent','Level0','2026-12-06T10:00Z'],
      ['2026-12-06','Teacher','Remote','Present','Level0','2026-12-06T11:00Z',1],
      ['invalid','Teacher','Remote','Absent','Level0']
    ] : range.startsWith('Level0') ? [['Remote']] : []
  }))}}) };
  const {Store,Dashboard,content} = await setup(values);
  Store.setStudentsForLevel('Level0',['Local']);
  Store.appendLogs([{student:'Local',status:'Absent',level:'Level0',date:'2026-12-13'}]);
  const original = JSON.stringify(Store.getLogs());
  await Dashboard.init('Level0');
  assert.match(content.innerHTML,/Remote/);
  assert.match(content.innerHTML,/1 of 1 weeks/);
  assert.doesNotMatch(content.innerHTML,/Local/);
  values.batchGet = async () => { throw Error('Offline'); };
  await Dashboard.refresh();
  assert.match(content.innerHTML,/Browser records only/);
  assert.match(content.innerHTML,/Local/);
  assert.equal(JSON.stringify(Store.getLogs()),original);
});
