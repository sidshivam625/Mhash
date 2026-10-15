"""Writes the sample inputs next to this file. Everything here is SIMULATED and targets the incident `sim-flood-rich-s42`
(an invented Assam river flood). Times are on 15 Oct 2026, all in the past. Run again any time: the output is deterministic.

    python pipeline/samples/make_samples.py          # fixed times
    python pipeline/samples/make_samples.py --live   # the gauge series ends five minutes ago, so Chronos-2 sees a current series (it ignores one older than an hour)

The files are deliberately a little messy, because real inputs are: different formats, units, spellings, one unknown place,
negations and questions in prose, a timestamp with no time zone, a PDF, and audio the pipeline cannot read yet.
"""
import json
import math
import struct
import sys
import wave
from datetime import datetime, timedelta, timezone
from pathlib import Path

here = Path(__file__).parent

# 1. A shelter status sheet from a district office: wide table, local times with no zone, "12 beds" in a cell, one unknown place.
(here / 'shelter_status.csv').write_text('\n'.join([
    'Shelter,Beds free,Status,As of (IST)',
    'Panchayat office,34,Open,2026-10-15 09:15',
    'Relief camp at Government Primary School,0,Full,2026-10-15 09:20',
    'Temple compound,12 beds,Open,2026-10-15 09:05',
    'Relief camp at the college hostel,58,open,2026-10-15 09:30',
    'Community hall Bhatiapara,40,Open,2026-10-15 09:10',
]) + '\n', encoding='utf-8')

# 2. A river gauge telemetry file: JSON series, 15-minute readings in FEET, 49 points (12 hours), the place stated in the file.
if '--live' in sys.argv:
    latest = datetime.now(timezone.utc) - timedelta(minutes=5)
    end = latest.replace(minute=latest.minute - latest.minute % 15, second=0, microsecond=0)
else:
    end = datetime(2026, 10, 15, 8, 0, tzinfo=timezone.utc)
start = end - timedelta(hours=12)
readings = []
for i in range(49):
    ft = 18.0 + 0.11 * i + 0.35 * math.sin(i / 5.0)          # a slowly rising river with a little swell
    readings.append({'time': (start + timedelta(minutes=15 * i)).strftime('%Y-%m-%dT%H:%M:%SZ'), 'value': round(ft, 2)})
(here / 'mainao_gauge_series.json').write_text(json.dumps(
    {'station': 'Mainao river gauge', 'parameter': 'gauge height', 'unit': 'ft', 'readings': readings}, indent=1) + '\n', encoding='utf-8')

# 3. A control-room bulletin: prose with explicit times, a negation, a question, an unconfirmed figure, a future plan.
(here / 'district_bulletin.txt').write_text('\n'.join([
    'DISTRICT FLOOD CONTROL ROOM - BULLETIN 14 (simulated)',
    'Issued 2026-10-15T08:30:00Z',
    '',
    'Mainao river gauge river level is 6.9 m at 2026-10-15T08:00:00Z.',
    'Embankment road is closed at 2026-10-15T07:45:00Z.',
    'Market road is not closed.',
    'Temple compound capacity is 12 spaces at 2026-10-15T08:10:00Z.',
    'Is Panchayat road open?',
    'Sundarpur river gauge river level is 8.4 m, unconfirmed.',
    'Relief camp at the college hostel is full at 2026-10-15T08:20:00Z.',
    'The control room will update the evacuation order for Rangapani village tomorrow.',
]) + '\n', encoding='utf-8')

# 4. A local news feed: publication times are RSS dates, event times mostly absent, one place we do not track, one near-copy.
(here / 'news_feed.xml').write_text('''<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel><title>Brahmaputra Valley News (simulated)</title><link>https://example.invalid/news</link>
<item><title>Embankment road closed as river rises</title><link>https://example.invalid/news/1</link><pubDate>Thu, 15 Oct 2026 08:50:00 +0530</pubDate>
<description>Residents say the Embankment road is closed near the ferry ghat and traffic is being diverted.</description></item>
<item><title>Camp at Government Primary School reaches limit</title><link>https://example.invalid/news/2</link><pubDate>Thu, 15 Oct 2026 09:05:00 +0530</pubDate>
<description>The Relief camp at Government Primary School is full, officials said, and new arrivals are being sent elsewhere.</description></item>
<item><title>Community hall opens as new shelter</title><link>https://example.invalid/news/3</link><pubDate>Thu, 15 Oct 2026 09:20:00 +0530</pubDate>
<description>The Community hall Bhatiapara has 40 spaces and is open to families from low-lying areas.</description></item>
</channel></rss>
''', encoding='utf-8')

# 5. A road inspection workbook: real Excel, Excel date cells, a second sheet that is only notes.
import openpyxl
book = openpyxl.Workbook()
sheet = book.active
sheet.title = 'Inspections'
sheet.append(['Road', 'Inspected at', 'Condition', 'Inspector'])
for road, hour, condition in [('Embankment road', 7, 'Closed'), ('Market road', 7, 'Open'), ('Ferry ghat road', 8, 'Closed'),
                              ('Railway crossing road', 8, 'Restricted'), ('School road', 9, 'Open'), ('Old mill road', 9, 'Open')]:
    sheet.append([road, datetime(2026, 10, 15, hour, 20), condition, 'PWD inspection team'])
notes = book.create_sheet('Notes')
notes.append(['Remember to call the block office about diversion signs.'])
notes.append(['Next inspection round after lunch.'])
book.save(here / 'road_inspections.xlsx')

# 6. A one-page PDF (with a text layer) of a block office update.
import fitz
pdf = fitz.open()
page = pdf.new_page()
lines = ['BLOCK OFFICE UPDATE (simulated)', 'Issued 2026-10-15T09:00:00Z', '',
         'Bhatiapara river gauge river level is 7.6 m at 2026-10-15T08:55:00Z.',
         'Culvert road is closed at 2026-10-15T08:40:00Z.',
         'Panchayat office capacity is 30 spaces at 2026-10-15T08:45:00Z.']
for number, line in enumerate(lines):
    page.insert_text((60, 80 + 22 * number), line, fontsize=11)
pdf.save(here / 'block_office_update.pdf')

# 7. A field voice note. The real one is SPOKEN (run make_voice_note.ps1 on Windows: built-in text-to-speech). This only writes a
#    silent stand-in when that file is missing, and never overwrites the spoken one.
if not (here / 'field_voice_note.wav').exists():
    with wave.open(str(here / 'field_voice_note.wav'), 'wb') as audio:
        audio.setnchannels(1)
        audio.setsampwidth(2)
        audio.setframerate(8000)
        audio.writeframes(struct.pack('<' + 'h' * 800, *([0] * 800)))

print('samples written to', here)
