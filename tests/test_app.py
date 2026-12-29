import json
import unittest
from datetime import datetime
from io import BytesIO

from icalendar import Calendar
from openpyxl import Workbook

from app import app


def workbook_bytes(header='GRAFIK STYCZEN 2027', names=('Ala', 'Gosia', 'Ola')):
    workbook = Workbook()
    sheet = workbook.active
    sheet.append([header, None, None, None])
    sheet.append([None, datetime(2027, 1, 2), None, datetime(2027, 1, 3)])
    sheet.append(['Name', 'Shift', 'Hrs', 'Shift'])
    sheet.append([names[0], '8-16', 8, '14-21'])
    sheet.append([names[1], '9-17', 8, '15-21'])
    sheet.append([names[2], '12-18', 6, 'w'])
    sheet.append(['Total Paid', None, None, None])
    file = BytesIO()
    workbook.save(file)
    return file.getvalue()


class WebScheduleTests(unittest.TestCase):
    def setUp(self):
        self.client = app.test_client()
        self.workbook = workbook_bytes()

    def post_file(self, url, *, content=None, filename='schedule.xlsx', options=None):
        data = {'file': (BytesIO(self.workbook if content is None else content), filename)}
        if options is not None:
            data['options'] = json.dumps(options)
        response = self.client.post(url, data=data, content_type='multipart/form-data')
        self.addCleanup(response.close)
        return response

    def test_home_and_assets(self):
        for path in ('/', '/app.js', '/styles.css'):
            with self.client.get(path) as response:
                self.assertEqual(response.status_code, 200)

    def test_inspect_returns_people_and_month(self):
        response = self.post_file('/api/inspect')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json, {'month': 'styczen', 'employees': ['Ala', 'Gosia', 'Ola']})
        self.assertEqual(response.headers['Cache-Control'], 'no-store')

    def test_complete_calendar_with_highlights(self):
        response = self.post_file('/api/generate', options={
            'employee': 'Ala', 'selected_people': ['Gosia', 'Ola'],
            'nicknames': {'Gosia': 'G', 'Ola': 'O'},
        })
        self.assertEqual(response.status_code, 200)
        self.assertIn('grafik_styczen_Ala.ics', response.headers['Content-Disposition'])
        self.assertEqual(response.mimetype, 'text/calendar')
        events = {event.decoded('dtstart'): event for event in Calendar.from_ical(response.data).walk('VEVENT')}
        self.assertEqual(set(events), {datetime(2027, 1, 2, 8), datetime(2027, 1, 3, 14)})
        first = events[datetime(2027, 1, 2, 8)]
        second = events[datetime(2027, 1, 3, 14)]
        self.assertEqual(first.decoded('dtend'), datetime(2027, 1, 2, 16))
        self.assertEqual(second.decoded('dtend'), datetime(2027, 1, 3, 21))
        self.assertIn('OTWARCIE Z G', str(first['description']))
        self.assertIn('4h z O', str(first['description']))
        self.assertIn('ZAMKNIĘCIE Z G', str(second['description']))
        self.assertIn('Gosia: 9-17', str(first['description']))
        self.assertIn('Ola: 12-18', str(first['description']))
        self.assertIn('Gosia: 15-21', str(second['description']))
        self.assertIn('Ola: w', str(second['description']))
        self.assertNotIn('\nG: ', str(first['description']))
        self.assertNotIn('\nO: ', str(first['description']))
        self.assertNotIn('\nG: ', str(second['description']))
        self.assertNotIn('\nO: ', str(second['description']))

    def test_selected_person_without_nickname_uses_name_in_highlight_and_list(self):
        response = self.post_file('/api/generate', options={
            'employee': 'Ala', 'selected_people': ['Gosia'],
        })
        self.assertEqual(response.status_code, 200)
        events = {event.decoded('dtstart'): event for event in Calendar.from_ical(response.data).walk('VEVENT')}
        description = str(events[datetime(2027, 1, 2, 8)]['description'])
        self.assertIn('OTWARCIE Z Gosia', description)
        self.assertIn('Gosia: 9-17', description)

    def test_calendar_uses_first_names_in_regular_lines_and_aliases_only_in_highlights(self):
        workbook = workbook_bytes(names=('Ala Nowak', 'Gosia Kowalska', 'Ola Lis'))
        response = self.post_file('/api/generate', content=workbook, options={
            'employee': 'Ala Nowak', 'selected_people': ['Gosia Kowalska', 'Ola Lis'],
            'nicknames': {'Gosia Kowalska': 'G', 'Ola Lis': 'O'},
        })
        self.assertEqual(response.status_code, 200)
        events = {event.decoded('dtstart'): event for event in Calendar.from_ical(response.data).walk('VEVENT')}
        self.assertEqual(str(events[datetime(2027, 1, 2, 8)]['description']),
                         'OTWARCIE Z G\n4h z O\nGosia: 9-17\nOla: 12-18\n')
        self.assertEqual(str(events[datetime(2027, 1, 3, 14)]['description']),
                         'ZAMKNIĘCIE Z G\nGosia: 15-21\nOla: wolne\n')

        response = self.post_file('/api/generate', content=workbook, options={
            'employee': 'Ala Nowak', 'selected_people': ['Gosia Kowalska'],
        })
        events = {event.decoded('dtstart'): event for event in Calendar.from_ical(response.data).walk('VEVENT')}
        self.assertIn('OTWARCIE Z Gosia\n', str(events[datetime(2027, 1, 2, 8)]['description']))

    def test_person_must_belong_to_uploaded_file(self):
        response = self.post_file('/api/generate', options={'employee': 'Nieznany'})
        self.assertEqual(response.status_code, 400)
        self.assertIn('Wybierz osobę', response.json['error'])

    def test_invalid_highlights_are_rejected(self):
        response = self.post_file('/api/generate', options={'employee': 'Ala', 'selected_people': ['Nieznany']})
        self.assertEqual(response.status_code, 400)
        response = self.post_file('/api/generate', options={'employee': 'Ala', 'selected_people': ['Ala']})
        self.assertEqual(response.status_code, 400)

    def test_missing_or_invalid_upload(self):
        self.assertEqual(self.client.post('/api/inspect').status_code, 400)
        self.assertEqual(self.post_file('/api/inspect', filename='schedule.pdf').status_code, 400)
        self.assertEqual(self.post_file('/api/inspect', content=b'not an Excel file').status_code, 400)
        self.assertEqual(self.post_file('/api/inspect', content=workbook_bytes('GRAFIK')).status_code, 400)

    def test_too_large_upload_returns_explanation(self):
        response = self.post_file('/api/inspect', content=b'x' * (10 * 1024 * 1024 + 1))
        self.assertEqual(response.status_code, 413)
        self.assertIn('10 MB', response.json['error'])

    def test_unicode_filename_and_independent_requests(self):
        first = self.post_file('/api/generate', options={'employee': 'Ala'})
        second = self.post_file('/api/generate', options={'employee': 'Gosia'})
        self.assertIn('grafik_styczen_Ala.ics', first.headers['Content-Disposition'])
        self.assertIn('grafik_styczen_Gosia.ics', second.headers['Content-Disposition'])
        self.assertNotEqual(first.data, second.data)


if __name__ == '__main__':
    unittest.main()

