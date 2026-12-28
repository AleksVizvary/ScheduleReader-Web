import sys
from io import BytesIO
from pathlib import Path
from flask import Flask, jsonify, request, send_file

ENGINE = Path(__file__).resolve().parent / 'engine'
sys.path.insert(0, str(ENGINE))
from parsing_xlsx import find_employees, find_month, load_schedule, parse_schedule_to_dict
from setting_calendar import add_days_to_cal
import json

app = Flask(__name__, static_folder='static', static_url_path='')

@app.get('/')
def index():
    return app.send_static_file('index.html')

@app.post('/api/inspect')
def inspect():
    content = request.files['file'].read()
    return jsonify(month=find_month(BytesIO(content)), employees=find_employees(load_schedule(BytesIO(content))))

@app.post('/api/generate')
def generate():
    content = request.files['file'].read()
    rows = load_schedule(BytesIO(content))
    employees = find_employees(rows)
    options = json.loads(request.form.get('options', '{}'))
    schedule = parse_schedule_to_dict(rows, employees)
    calendar = add_days_to_cal(schedule, None, options['employee'], 'Kraków, Polska', 'Praca', nicknames=options.get('nicknames', {}), selected_people=options.get('selected_people', []))
    return send_file(BytesIO(calendar.to_ical()), mimetype='text/calendar', as_attachment=True, download_name='grafik.ics')
