import json
import logging
import re
import sys
from io import BytesIO
from pathlib import Path
from zipfile import BadZipFile, ZipFile

from flask import Flask, jsonify, request, send_file
from werkzeug.exceptions import RequestEntityTooLarge

ENGINE = Path(__file__).resolve().parent / 'engine' / 'program'
sys.path.insert(0, str(ENGINE))
from parsing_xlsx import find_employees, find_month, load_schedule, parse_schedule_to_dict
from setting_calendar import add_days_to_cal


app = Flask(__name__, static_folder='static', static_url_path='')
app.config['MAX_CONTENT_LENGTH'] = 10 * 1024 * 1024
logging.getLogger('openpyxl').setLevel(logging.ERROR)


class ScheduleError(Exception):
    pass


def read_upload():
    uploaded = request.files.get('file')
    if uploaded is None or not uploaded.filename:
        raise ScheduleError('Wybierz plik grafiku.')
    if Path(uploaded.filename).suffix.lower() != '.xlsx':
        raise ScheduleError('Wybierz plik Excel w formacie .xlsx.')
    content = uploaded.read()
    try:
        with ZipFile(BytesIO(content)) as archive:
            entries = archive.infolist()
            if len(entries) > 2000 or sum(item.file_size for item in entries) > 100 * 1024 * 1024:
                raise ScheduleError('Plik grafiku jest zbyt duży do przetworzenia.')
    except BadZipFile as error:
        raise ScheduleError('Nie udało się otworzyć pliku Excel.') from error
    return content


def inspect_workbook(content):
    try:
        month = find_month(BytesIO(content))
        rows = load_schedule(BytesIO(content))
        employees = find_employees(rows)
    except (ValueError, KeyError, BadZipFile, OSError, TypeError, IndexError) as error:
        raise ScheduleError('Nie udało się odczytać grafiku. Sprawdź jego zawartość.') from error
    if not employees:
        raise ScheduleError('Nie znaleziono osób w grafiku.')
    return month, rows, employees


def read_options(employees):
    try:
        options = json.loads(request.form.get('options', '{}'))
    except (TypeError, ValueError) as error:
        raise ScheduleError('Nieprawidłowe ustawienia kalendarza.') from error
    if not isinstance(options, dict):
        raise ScheduleError('Nieprawidłowe ustawienia kalendarza.')
    employee = options.get('employee')
    selected = options.get('selected_people', [])
    names = options.get('nicknames', {})
    if not isinstance(employee, str) or employee not in employees:
        raise ScheduleError('Wybierz osobę z grafiku.')
    if not isinstance(selected, list) or any(not isinstance(name, str) or name not in employees or name == employee for name in selected):
        raise ScheduleError('Nieprawidłowa lista wyróżnionych osób.')
    if not isinstance(names, dict) or any(not isinstance(k, str) or k not in selected or not isinstance(v, str) or len(v) > 100 for k, v in names.items()):
        raise ScheduleError('Nieprawidłowe imiona zastępcze.')
    return employee, selected, {name: value.strip() for name, value in names.items()}


@app.errorhandler(ScheduleError)
def handle_schedule_error(error):
    return jsonify(error=str(error)), 400


@app.errorhandler(RequestEntityTooLarge)
def handle_large_file(error):
    return jsonify(error='Plik jest zbyt duży. Maksymalny rozmiar to 10 MB.'), 413


@app.after_request
def prevent_caching(response):
    if request.path.startswith('/api/'):
        response.headers['Cache-Control'] = 'no-store'
    return response


@app.get('/')
def index():
    return app.send_static_file('index.html')


@app.post('/api/inspect')
def inspect():
    month, _, employees = inspect_workbook(read_upload())
    return jsonify(month=month, employees=employees)


@app.post('/api/generate')
def generate():
    month, rows, employees = inspect_workbook(read_upload())
    employee, selected, names = read_options(employees)
    try:
        schedule = parse_schedule_to_dict(rows, employees)
        calendar = add_days_to_cal(schedule, None, employee, 'Kraków, Polska', 'Praca',
                                   nicknames=names, selected_people=selected)
        content = calendar.to_ical()
    except (ValueError, TypeError, IndexError, KeyError, OverflowError) as error:
        raise ScheduleError('Nie udało się odczytać zmian w grafiku.') from error
    safe_employee = re.sub(r'[\\/\x00-\x1f\x7f]+', '_', employee).strip().replace(' ', '_')
    filename = f'grafik_{month}_{safe_employee}.ics'
    return send_file(BytesIO(content), mimetype='text/calendar', as_attachment=True,
                     download_name=filename)


if __name__ == '__main__':
    app.run(host='127.0.0.1', port=5000)
