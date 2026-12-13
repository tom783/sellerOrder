"""원본 투영 함수를 재사용하되 파일을 쓰지 않는다(sync_spec.py --check 후속 전까지)."""
import hashlib
import importlib.util
import json
import sys
from pathlib import Path

sys.dont_write_bytecode = True
root = Path(__file__).resolve().parents[2]
tool = root / 'docs/planning/tools/sync_spec.py'
spec = importlib.util.spec_from_file_location('sync_spec', tool)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
plan = json.loads((root / 'docs/planning/index.json').read_text())
content = (root / plan['sources']['service_spec']['path']).read_text()
actual = module.START + content.split(module.START, 1)[1].split(module.END, 1)[0] + module.END
assert actual == module.render(plan), 'SERVICE_SPEC 부록과 기획 원장이 다릅니다(sync_spec.py 실행 필요).'
for source in ('functional', 'service_spec'):
    entry = plan['sources'][source]
    digest = hashlib.sha256((root / entry['path']).read_bytes()).hexdigest()
    assert digest == entry['sha256'], f'{source} 원본 hash가 다릅니다.'
print('기획 원장·부록·원본 hash 일치(파일 변경 없음).')
