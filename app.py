import sys
from io import BytesIO
from pathlib import Path
from flask import Flask, jsonify, request

ENGINE = Path(__file__).resolve().parent / 'engine'
sys.path.insert(0, str(ENGINE))
from parsing_xlsx import find_employees, find_month, load_schedule

app = Flask(__name__, static_folder='static', static_url_path='')

@app.get('/')
def index():
    return app.send_static_file('index.html')

@app.post('/api/inspect')
def inspect():
    content = request.files['file'].read()
    return jsonify(month=find_month(BytesIO(content)), employees=find_employees(load_schedule(BytesIO(content))))
