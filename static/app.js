const byId = (id) => document.getElementById(id);
const state = { file: null, employees: [], month: '', employee: '', selected: new Set(), aliases: {}, result: null, busy: false };
const screens = ['home', 'people', 'highlights'];

function showScreen(name, push = false) {
  if (!screens.includes(name)) name = 'home';
  for (const screen of screens) byId(screen).hidden = screen !== name;
  byId('accent-settings').hidden = name !== 'home';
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

let selectedAccent = 'blue';
try { selectedAccent = JSON.parse(localStorage.getItem('schedulereader.preferences.v1') || '{}').accent || 'blue'; } catch (_) {}
function setAccent(value) {
  selectedAccent = value;
  document.documentElement.dataset.accent = value;
  document.querySelectorAll('.accent-swatch').forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.accent === value));
  });
}
byId('accent-settings').addEventListener('click', () => byId('accent-dialog').showModal());
byId('close-accent').addEventListener('click', () => byId('accent-dialog').close());
document.querySelectorAll('.accent-swatch').forEach((button) => button.addEventListener('click', () => {
  setAccent(button.dataset.accent);
  try { localStorage.setItem('schedulereader.preferences.v1', JSON.stringify({ accent: selectedAccent })); } catch (_) {}
}));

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

function renderHighlights() {
  const list = byId('highlights-list');
  list.replaceChildren();
  for (const name of state.employees.filter((person) => person !== state.employee)) {
    const row = document.createElement('div');
    row.className = 'highlight';
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = state.selected.has(name);
    checkbox.id = `highlight-${state.employees.indexOf(name)}`;
    const nameLabel = document.createElement('label');
    nameLabel.className = 'highlight-name';
    nameLabel.htmlFor = checkbox.id;
    nameLabel.textContent = name;
    checkbox.addEventListener('change', () => {
      if (checkbox.checked) state.selected.add(name); else state.selected.delete(name);
      clearResult();
      setStatus();
      updateHome();
      renderHighlights();
    });
    row.append(checkbox, nameLabel);
    if (checkbox.checked) {
      const wrapper = document.createElement('label');
      wrapper.className = 'alias-wrap';
      wrapper.textContent = 'Imię zastępcze';
      const input = document.createElement('input');
      input.type = 'text';
      input.maxLength = 100;
      input.value = state.aliases[name] || '';
      input.setAttribute('aria-label', `Imię zastępcze dla ${name}`);
      input.addEventListener('input', () => {
        state.aliases[name] = input.value;
        clearResult();
        setStatus();
        });
      wrapper.append(input);
      row.append(wrapper);
    }
    list.append(row);
  }
}
byId('choose-highlights').addEventListener('click', () => { renderHighlights(); showScreen('highlights', true); });

function responseFilename(response) {
  const header = response.headers.get('Content-Disposition') || '';
  const encoded = header.match(/filename\*=UTF-8''([^;]+)/i);
  if (encoded) {
    try { return decodeURIComponent(encoded[1]); } catch (_) { /* Fall back to the filename below. */ }
  }
  const simple = header.match(/filename="?([^";]+)"?/i);
  return simple ? simple[1] : `grafik_${state.month}_${state.employee.replaceAll(' ', '_')}.ics`;
}

byId('generate').addEventListener('click', async () => {
  state.busy = true;
  clearResult();
  setStatus('Tworzę kalendarz…');
  updateHome();
  try {
    const names = Object.fromEntries([...state.selected].filter((name) => state.aliases[name]?.trim()).map((name) => [name, state.aliases[name].trim()]));
    const response = await postFile('/api/generate', { employee: state.employee, selected_people: [...state.selected], nicknames: names });
    const blob = await response.blob();
    const filename = responseFilename(response);
    state.result = { blob, filename, url: URL.createObjectURL(blob) };
    byId('result-name').textContent = filename;
    byId('dialog-file-name').textContent = filename;
    byId('download-file').href = state.result.url;
    byId('download-file').download = filename;
    byId('result-group').hidden = false;
    setStatus();
  } catch (error) {
    setStatus(error.message || 'Nie udało się połączyć z serwerem.', true);
  } finally {
    state.busy = false;
    updateHome();
  }
});

byId('show-result').addEventListener('click', () => byId('file-actions').showModal());
byId('close-actions').addEventListener('click', () => byId('file-actions').close());
byId('download-file').addEventListener('click', () => byId('file-actions').close());
byId('share-file').addEventListener('click', async () => {
  if (!state.result) return;
  const file = new File([state.result.blob], state.result.filename, { type: 'text/calendar' });
  if (!navigator.share || !navigator.canShare?.({ files: [file] })) {
    byId('file-actions').close();
    setStatus('Ta przeglądarka nie obsługuje udostępniania pliku. Wybierz „Zapisz w Plikach”.', true);
    return;
  }
  try {
    await navigator.share({ files: [file] });
    byId('file-actions').close();
  } catch (error) {
    if (error.name !== 'AbortError') {
      byId('file-actions').close();
      setStatus('Nie udało się udostępnić pliku.', true);
    }
  }
});
updateHome();
setAccent(selectedAccent);
