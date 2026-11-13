"""Package a verified frontend build, keeping server settings and data in place."""
import hashlib
import json
from pathlib import Path
import sys
import tarfile

root = Path(__file__).resolve().parents[2]
build = Path(sys.argv[1]).resolve()
baseline = json.loads(Path(sys.argv[2]).read_text())
out = Path(sys.argv[3]).resolve()
out.mkdir(parents=True, exist_ok=True)
changed = [
    'components/profile-page.tsx', 'components/catalog-fields.tsx',
    'components/groups-page.tsx', 'components/job-details-dialog.tsx',
    'components/upload-progress.tsx', 'lib/api.ts',
    'lib/upload-progress.ts', 'integration.css',
]
sha = lambda p: hashlib.sha256(p.read_bytes()).hexdigest()
for name, digest in baseline.items():
    if (build / name).is_file() and name not in changed:
        assert sha(build / name) == digest, 'Unrelated build difference: ' + name
for name in changed:
    assert sha(build / name) == sha(root / 'castyar/frontend' / name), name
sources = ['castyar/frontend/' + name for name in changed] + [
    'castyar/scripts/upload-progress-browser-smoke.cjs',
    'castyar/scripts/package-upload-loading.py',
    'castyar/deploy/release-upload-loading.py',
]
with tarfile.open(out / 'source.tar.gz', 'w:gz') as archive:
    for name in sources:
        archive.add(root / name, arcname=name, recursive=False)
with tarfile.open(out / 'runtime.tar.gz', 'w:gz') as archive:
    for path in (build / '.next').rglob('*'):
        relative = path.relative_to(build)
        if path.is_file() and not any(part in relative.parts for part in ['cache', 'standalone', 'dev', 'diagnostics', 'types']):
            archive.add(path, arcname=relative.as_posix(), recursive=False)
manifest = {
    'files': {name: sha(out / name) for name in ['source.tar.gz', 'runtime.tar.gz']},
    'dependencies': baseline,
    'sourceFiles': sources,
    'dataPolicy': 'Frontend only. Preserve accounts, files, SMS configuration, API and database.',
}
(out / 'manifest.json').write_text(json.dumps(manifest, indent=2))
print('Packaged frontend runtime:', (out / 'runtime.tar.gz').stat().st_size, 'bytes')
