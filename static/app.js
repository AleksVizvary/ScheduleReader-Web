const byId = (id) => document.getElementById(id);
const state = { file: null, employees: [], month: '', employee: '', selected: new Set(), aliases: {}, result: null, busy: false };
const screens = ['home', 'people', 'highlights'];

function showScreen(name, push = false) {
  if (!screens.includes(name)) name = 'home';
  for (const screen of screens) byId(screen).hidden = screen !== name;
  if (push) history.pushState({ screen: name }, '');
  window.scrollTo(0, 0);
}
window.addEventListener('popstate', (event) => showScreen(event.state?.screen || 'home'));
document.querySelectorAll('[data-back]').forEach((button) => button.addEventListener('click', () => history.back()));

function setStatus(message = '', error = false) {
  const status = byId('status');
  status.textContent = message;
  status.classList.toggle('error', error);
}

function clearResult() {
  if (state.result) URL.revokeObjectURL(state.result.url);
  state.result = null;
  byId('result-group').hidden = true;
}

function pluralPeople(count) {
  if (count === 1) return '1 osoba';
  if (count % 10 >= 2 && count % 10 <= 4 && !(count % 100 >= 12 && count % 100 <= 14)) return `${count} osoby`;
  return `${count} osób`;
}

function updateHome() {
  byId('file-name').textContent = state.file?.name || 'Wybierz';
  byId('person-name').textContent = state.employee || 'Wybierz';
  byId('highlights-count').textContent = state.selected.size ? pluralPeople(state.selected.size) : 'Opcjonalnie';
  byId('choose-file').disabled = state.busy;
  byId('choose-person').disabled = state.busy || !state.file;
  byId('choose-highlights').disabled = state.busy || !state.employee;
  byId('generate').disabled = state.busy || !state.file || !state.employee;
}

async function postFile(url, options) {
  const form = new FormData();
  form.append('file', state.file);
  if (options) form.append('options', JSON.stringify(options));
  const response = await fetch(url, { method: 'POST', body: form });
  if (!response.ok) {
    let message = 'Nie udało się przetworzyć grafiku.';
    try { message = (await response.json()).error || message; } catch (_) { /* Use the generic message. */ }
    throw new Error(message);
  }
  return response;
}

byId('choose-file').addEventListener('click', () => byId('file-input').click());
byId('file-input').addEventListener('change', async (event) => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  const previousFile = state.file;
  state.file = file;
  state.busy = true;
  updateHome();
  setStatus('Odczytuję grafik…');
  try {
    const info = await (await postFile('/api/inspect')).json();
    state.employees = info.employees;
    state.month = info.month;
    state.employee = '';
    state.selected.clear();
    state.aliases = {};
    clearResult();
    setStatus();
  } catch (error) {
    state.file = previousFile;
    setStatus(error.message || 'Nie udało się połączyć z serwerem.', true);
  } finally {
    state.busy = false;
    updateHome();
  }
});

function renderPeople() {
  const list = byId('people-list');
  list.replaceChildren();
  for (const name of state.employees) {
    const label = document.createElement('label');
    label.className = 'person';
    const title = document.createElement('span');
    title.textContent = name;
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'employee';
    radio.checked = state.employee === name;
    radio.addEventListener('change', () => {
      state.employee = name;
      state.selected.delete(name);
      clearResult();
      setStatus();
      updateHome();
      history.back();
    });
    label.append(title, radio);
    list.append(label);
  }
}
byId('choose-person').addEventListener('click', () => { renderPeople(); showScreen('people', true); });


updateHome();
