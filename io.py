"""Bounded local artifacts and atomic normalized bundles; no network/model imports."""
import csv
import hashlib
import io
import json
import os
from pathlib import Path
import shutil
import tempfile

from .contracts import Report, identity

MAX_BYTES=32*1024**2
MAX_ROWS=50000


def strict_json(raw):
    def pairs(items):
        result={}
        for key,value in items:
            if key in result:raise ValueError(f'Duplicate JSON key: {key}')
            result[key]=value
        return result
    def reject(value):raise ValueError(f'Nonfinite JSON number: {value}')
    return json.loads(raw,object_pairs_hook=pairs,parse_constant=reject)


def read_input(path):
    path=Path(path)
    if path.stat().st_size>MAX_BYTES:raise ValueError('Input exceeds 32MB bound')
    raw=path.read_bytes()
    if len(raw)>MAX_BYTES:raise ValueError('Input grew beyond bound')
    checksum=hashlib.sha256(raw).hexdigest()
    content=raw.decode('utf-8-sig')
    if path.suffix.lower()=='.csv':
        reader=csv.DictReader(io.StringIO(content))
        if not reader.fieldnames or len(reader.fieldnames)!=len(set(reader.fieldnames)):
            raise ValueError('Missing/duplicate CSV columns')
        rows=[]
        for row in reader:
            if len(rows)>=MAX_ROWS:raise ValueError('Too many input rows')
            if None in row:raise ValueError('CSV row has surplus columns')
            rows.append(row)
        return rows,checksum
    if path.suffix.lower() in ('.jsonl','.ndjson'):
        lines=content.splitlines()
        if len(lines)>MAX_ROWS or any(len(line)>131072 for line in lines):
            raise ValueError('JSONL exceeds row/line bound')
        return [strict_json(line) for line in lines if line.strip()],checksum
    value=strict_json(content)
    rows=value if isinstance(value,list) else [value]
    if len(rows)>MAX_ROWS:raise ValueError('Too many input rows')
    return rows,checksum


def write_json(path,value):
    path=Path(path)
    with path.open('x',encoding='utf-8',newline='\n') as f:
        json.dump(value,f,indent=2,sort_keys=True,allow_nan=False,ensure_ascii=False);f.write('\n')


def write_bundle(result,destination,*,input_path,context):
    destination=Path(destination)
    if destination.exists():raise FileExistsError('Preserve the old bundle; choose a new output directory')
    destination.parent.mkdir(parents=True,exist_ok=True)
    staging=Path(tempfile.mkdtemp(prefix='shelter-',dir=destination.parent))
    try:
        with (staging/'reports.jsonl').open('x',encoding='utf-8',newline='\n') as f:
            for report in result.reports:f.write(json.dumps(report.to_dict(),sort_keys=True,allow_nan=False)+'\n')
        write_json(staging/'quarantine.json',result.quarantine)
        files={p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in staging.iterdir()}
        write_json(staging/'manifest.json',dict(result.summary(),format='shelter_adapter_bundle_v1',
            input_path=str(Path(input_path).resolve()),context=context,files=files,
            source_identity=source_identity(),forecast_status='not_trained_for_shelter'))
        os.rename(staging,destination)
    except BaseException:
        # Resolve and verify this task-owned staging directory before recursive removal.
        if staging.exists() and staging.resolve().is_relative_to(destination.parent.resolve()):
            shutil.rmtree(staging)
        raise


def load_bundle(directory):
    directory=Path(directory).resolve()
    manifest=strict_json((directory/'manifest.json').read_text(encoding='utf-8'))
    if manifest['format']!='shelter_adapter_bundle_v1':raise ValueError('Unknown bundle format')
    for name,checksum in manifest['files'].items():
        p=(directory/name).resolve()
        if not p.is_relative_to(directory) or hashlib.sha256(p.read_bytes()).hexdigest()!=checksum:
            raise ValueError('Bundle artifact integrity failure: '+name)
    if 'reports.jsonl' not in manifest['files']:raise ValueError('Manifest omits reports')
    rows,_=read_input(directory/'reports.jsonl')
    reports=[Report.from_dict(row) for row in rows]
    if len(reports)!=manifest['accepted_reports']:raise ValueError('Report count mismatch')
    return reports,manifest


def source_identity():
    root=Path(__file__).parent
    files={p.relative_to(root).as_posix():hashlib.sha256(p.read_bytes()).hexdigest()
           for p in sorted(root.rglob('*.py'))}
    return {'files':files,'sha256':identity(files)}
