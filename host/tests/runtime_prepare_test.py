import importlib.util
import json
from pathlib import Path
import subprocess
import tempfile
import unittest

spec = importlib.util.spec_from_file_location('runtime_prepare', Path(__file__).resolve().parents[1] / 'release/runtime-prepare.py')
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class PrepareTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        root = Path(self.temp.name)
        self.source = root / 'source'
        self.volume = root / 'volume'
        (self.source / 'recipes/host').mkdir(parents=True)
        (self.source / 'release').mkdir()
        (self.source / 'recipes/host/manifest.json').write_text(json.dumps({'archive': {'sha256': 'a'*64, 'version': '7891cb0'}}))
        self.patcher = self.source / 'release/patch-host.py'
        self.patcher.write_text("import sys\nfrom pathlib import Path\np = Path(sys.argv[sys.argv.index('--output')+1])\n(p/'original').mkdir(parents=True)\n(p/'seed').mkdir()\n(p/'original/version').write_text('7891cb0')\n(p/'seed/test').write_text('patched')\n")
        self.ref = 'ghcr.io/example/patch@sha256:' + 'b'*64

    def test_first_prepare_and_cache(self):
        module.prepare(self.source, self.volume, self.ref)
        self.assertEqual((self.volume/'app/artifacts/host-7891cb0/sand-host/version').read_text(), '7891cb0')
        self.assertEqual((self.volume/'app/seed/test').read_text(), 'patched')
        self.patcher.write_text('raise SystemExit(1)')
        module.prepare(self.source, self.volume, self.ref)

    def test_new_digest_refused(self):
        module.prepare(self.source, self.volume, self.ref)
        with self.assertRaises(ValueError):
            module.prepare(self.source, self.volume, self.ref[:-1]+'c')

    def test_failure_leaves_no_app_and_can_retry(self):
        old = self.patcher.read_text()
        self.patcher.write_text('raise SystemExit(1)')
        with self.assertRaises(subprocess.CalledProcessError):
            module.prepare(self.source, self.volume, self.ref)
        self.assertFalse((self.volume/'app').exists())
        self.patcher.write_text(old)
        module.prepare(self.source, self.volume, self.ref)
        self.assertTrue((self.volume/'app/.prepared.json').is_file())

    def test_mutable_tag_rejected(self):
        with self.assertRaises(ValueError):
            module.prepare(self.source, self.volume, 'ghcr.io/example/patch:latest')
        self.assertFalse(self.volume.exists())

    def test_retry_clears_abandoned_staging_directory(self):
        abandoned = self.volume / '.prepare-interrupted'
        abandoned.mkdir(parents=True)
        (abandoned / 'partial-download.tgz').write_bytes(b'partial')
        module.prepare(self.source, self.volume, self.ref)
        self.assertFalse(abandoned.exists())
        self.assertTrue((self.volume / 'app/.prepared.json').is_file())


if __name__ == '__main__':
    unittest.main()
