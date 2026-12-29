const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'static/index.html'), 'utf8');
const script = fs.readFileSync(path.join(root, 'static/app.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'static/styles.css'), 'utf8');

function makeApp(savedPreferences = null) {
  const dom = new JSDOM(html, { url: 'http://localhost/', runScripts: 'outside-only' });
  const { window } = dom;
  const requests = [];
  window.scrollTo = () => {};
  window.URL.createObjectURL = () => 'blob:test-calendar';
  window.URL.revokeObjectURL = () => {};
  window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  window.HTMLDialogElement.prototype.close = function () { this.open = false; };
  if (savedPreferences !== null) window.localStorage.setItem('schedulereader.preferences.v1', savedPreferences);
  window.fetch = async (url, options) => {
    requests.push({ url, form: options.body });
    if (url === '/api/inspect') {
      return { ok: true, json: async () => ({ month: 'styczen', employees: ['Ala', 'Gosia'] }) };
    }
    return {
      ok: true,
      headers: { get: () => 'attachment; filename="grafik_styczen_Ala.ics"' },
      blob: async () => new window.Blob(['BEGIN:VCALENDAR'], { type: 'text/calendar' }),
    };
  };
  window.eval(script);
  return { dom, window, document: window.document, requests };
}

async function waitFor(predicate) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('Timed out waiting for interface update');
}

test('wybór osób, imię zastępcze, generowanie i zmiana ustawień', async () => {
  const { dom, window, document, requests } = makeApp();
  try {
    assert.equal(document.getElementById('generate').disabled, true);
    const input = document.getElementById('file-input');
    const file = new window.File(['example'], 'grafik.xlsx');
    Object.defineProperty(input, 'files', { configurable: true, value: [file] });
    input.dispatchEvent(new window.Event('change'));
    await waitFor(() => !document.getElementById('choose-person').disabled);
    assert.equal(document.getElementById('file-name').textContent, 'grafik.xlsx');

    document.getElementById('choose-person').click();
    document.querySelector('#people-list input').click();
    await waitFor(() => !document.getElementById('home').hidden);
    assert.equal(document.getElementById('person-name').textContent, 'Ala');

    document.getElementById('choose-highlights').click();
    document.querySelector('#highlights-list input[type=checkbox]').click();
    const alias = document.querySelector('#highlights-list input[type=text]');
    alias.value = 'G';
    alias.dispatchEvent(new window.Event('input'));
    document.querySelector('#highlights .done').click();
    await waitFor(() => !document.getElementById('home').hidden);
    assert.equal(document.getElementById('highlights-count').textContent, '1 osoba');

    document.getElementById('generate').click();
    await waitFor(() => !document.getElementById('result-group').hidden);
    assert.equal(document.getElementById('result-name').textContent, 'grafik_styczen_Ala.ics');
    assert.deepEqual(JSON.parse(requests[1].form.get('options')), {
      employee: 'Ala', selected_people: ['Gosia'], nicknames: { Gosia: 'G' },
    });
    document.getElementById('show-result').click();
    assert.equal(document.getElementById('file-actions').open, true);
    assert.equal(document.getElementById('download-file').download, 'grafik_styczen_Ala.ics');
    document.getElementById('close-actions').click();

    document.getElementById('choose-highlights').click();
    document.querySelector('#highlights-list input[type=checkbox]').click();
    assert.equal(document.getElementById('result-group').hidden, true);
  } finally {
    dom.window.close();
  }
});

test('błąd odczytu pliku jest widoczny', async () => {
  const { dom, window, document } = makeApp();
  try {
    window.fetch = async () => ({ ok: false, json: async () => ({ error: 'Nieprawidłowy plik' }) });
    const input = document.getElementById('file-input');
    Object.defineProperty(input, 'files', { configurable: true, value: [new window.File(['x'], 'bledny.xlsx')] });
    input.dispatchEvent(new window.Event('change'));
    await waitFor(() => document.getElementById('status').textContent === 'Nieprawidłowy plik');
    assert.equal(document.getElementById('choose-person').disabled, true);
    assert.equal(document.getElementById('generate').disabled, true);
  } finally {
    dom.window.close();
  }
});

test('kolor i wybory są zapisywane i przywracane po ponownym otwarciu', async () => {
  const first = makeApp();
  let saved;
  try {
    const { window, document } = first;
    const input = document.getElementById('file-input');
    Object.defineProperty(input, 'files', { configurable: true, value: [new window.File(['example'], 'grafik.xlsx')] });
    input.dispatchEvent(new window.Event('change'));
    await waitFor(() => !document.getElementById('choose-person').disabled);
    document.getElementById('choose-person').click();
    document.querySelector('#people-list input').click();
    await waitFor(() => !document.getElementById('home').hidden);
    document.getElementById('choose-highlights').click();
    document.querySelector('#highlights-list input[type=checkbox]').click();
    const alias = document.querySelector('#highlights-list input[type=text]');
    alias.value = 'G';
    alias.dispatchEvent(new window.Event('input'));
    document.querySelector('#highlights .done').click();
    await waitFor(() => !document.getElementById('home').hidden);
    document.getElementById('accent-settings').click();
    document.querySelector('[data-accent="purple"]').click();
    assert.equal(document.documentElement.dataset.accent, 'purple');
    saved = window.localStorage.getItem('schedulereader.preferences.v1');
  } finally {
    first.dom.window.close();
  }

  const second = makeApp(saved);
  try {
    const { window, document } = second;
    assert.equal(document.documentElement.dataset.accent, 'purple');
    const input = document.getElementById('file-input');
    Object.defineProperty(input, 'files', { configurable: true, value: [new window.File(['example'], 'nowy.xlsx')] });
    input.dispatchEvent(new window.Event('change'));
    await waitFor(() => !document.getElementById('generate').disabled);
    assert.equal(document.getElementById('person-name').textContent, 'Ala');
    assert.equal(document.getElementById('highlights-count').textContent, '1 osoba');
    document.getElementById('choose-highlights').click();
    assert.equal(document.querySelector('#highlights-list input[type=checkbox]').checked, true);
    assert.equal(document.querySelector('#highlights-list input[type=text]').value, 'G');
  } finally {
    second.dom.window.close();
  }
});

test('uszkodzone ustawienia nie blokują aplikacji', () => {
  const { dom, document } = makeApp('{broken-json');
  try {
    assert.equal(document.documentElement.dataset.accent, 'blue');
    assert.equal(document.getElementById('choose-person').disabled, true);
  } finally {
    dom.window.close();
  }
});

test('każdy kolor pozostaje jedynym zaznaczonym po zamknięciu, otwarciu i odświeżeniu', () => {
  for (const color of ['blue', 'green', 'purple', 'orange', 'pink', 'gray']) {
    const first = makeApp();
    let saved;
    try {
      const { document, window } = first;
      assert.equal(document.querySelector('#accent-dialog [autofocus]').id, 'accent-title');
      document.getElementById('accent-settings').click();
      document.querySelector(`.accent-swatch[data-accent="${color}"]`).click();
      document.getElementById('close-accent').click();
      document.getElementById('accent-settings').click();
      const selected = document.querySelectorAll('.accent-swatch[aria-pressed="true"]');
      assert.equal(selected.length, 1, color);
      assert.equal(selected[0].dataset.accent, color);
      assert.equal(document.documentElement.dataset.accent, color);
      saved = window.localStorage.getItem('schedulereader.preferences.v1');
    } finally { first.dom.window.close(); }
    const reopened = makeApp(saved);
    try {
      const { document } = reopened;
      document.getElementById('accent-settings').click();
      const selected = document.querySelectorAll('.accent-swatch[aria-pressed="true"]');
      assert.equal(selected.length, 1, color);
      assert.equal(selected[0].dataset.accent, color);
      assert.equal(document.documentElement.dataset.accent, color);
    } finally { reopened.dom.window.close(); }
  }
});

test('paleta i interfejs korzystają z tych samych kolorów w obu motywach', () => {
  const { dom, document } = makeApp();
  try {
    const style = document.createElement('style');
    style.textContent = css;
    document.head.append(style);
    const rules = [...style.sheet.cssRules];
    const rootRule = rules.find((rule) => rule.selectorText === ':root');
    const darkRule = rules.find((rule) => rule.conditionText === '(prefers-color-scheme: dark)');
    const darkRoot = [...darkRule.cssRules].find((rule) => rule.selectorText === ':root');
    assert.equal(rootRule.style.getPropertyValue('--blue').trim(), 'var(--accent-blue)');
    for (const color of ['blue', 'green', 'purple', 'orange', 'pink', 'gray']) {
      const variable = `--accent-${color}`;
      assert.ok(rootRule.style.getPropertyValue(variable).trim(), `${color}: jasny`);
      assert.ok(darkRoot.style.getPropertyValue(variable).trim(), `${color}: ciemny`);
      const swatch = rules.find((rule) => rule.selectorText === `.accent-swatch[data-accent="${color}"]`);
      assert.equal(swatch.style.getPropertyValue('--swatch').trim(), `var(${variable})`);
      if (color !== 'blue') {
        const selected = rules.find((rule) => rule.selectorText === `html[data-accent="${color}"]`);
        assert.equal(selected.style.getPropertyValue('--blue').trim(), `var(${variable})`);
      }
    }
    for (const media of rules.filter((rule) => rule.conditionText === '(prefers-color-scheme: dark)')) {
      for (const rule of media.cssRules) assert.equal(rule.style.getPropertyValue('--blue'), '');
    }
  } finally { dom.window.close(); }
});
