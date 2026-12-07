#!/usr/bin/env python3
"""Prepare a private, versioned runtime volume from the patch-only image."""
import argparse
import fcntl
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]


def prepare(source, volume, image_ref, archive=None):
    # The reference must be immutable; it also identifies the project code and recipes.
    import re
    if not re.fullmatch(r'[^\s@]+@sha256:[0-9a-f]{64}', image_ref):
        raise ValueError('ROKBOT_PATCH_IMAGE must be pinned by sha256 digest')
    spec = json.loads((source / 'recipes/host/manifest.json').read_text())
    identity = {'image': image_ref, 'archive': spec['archive']['sha256']}
    volume.mkdir(parents=True, exist_ok=True)
    with (volume / '.prepare.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        app = volume / 'app'
        marker = app / '.prepared.json'
        if app.exists():
            if not marker.is_file() or json.loads(marker.read_text()) != identity:
                raise ValueError('Prepared volume belongs to another release or is incomplete; use a new volume')
        # A killed Prepare cannot run TemporaryDirectory's cleanup. The lock
        # keeps retries from removing the staging directory of an active run.
        for abandoned in volume.glob('.prepare-*'):
            if abandoned.is_dir() and not abandoned.is_symlink():
                shutil.rmtree(abandoned)
        if app.exists():
            return
        # Never modify a previously prepared application or the separate user-data volume.
        with tempfile.TemporaryDirectory(prefix='.prepare-', dir=volume) as temp:
            stage = Path(temp)
            generated = stage / 'generated'
            cmd = [sys.executable, str(source / 'release/patch-host.py'), '--output', str(generated)]
            if archive:
                cmd.extend(['--archive', str(archive)])
            subprocess.run(cmd, check=True, pass_fds=(lock.fileno(),))
            target = stage / 'app'
            shutil.copytree(source, target, symlinks=True)
            original = target / 'artifacts' / ('host-' + spec['archive']['version'])
            original.mkdir(parents=True)
            shutil.move(str(generated / 'original'), str(original / 'sand-host'))
            shutil.move(str(generated / 'seed'), str(target / 'seed'))
            # patch-host.py creates a private output directory; the runtime user
            # must be able to traverse the generated directories after mounting.
            for directory in (original / 'sand-host', target / 'seed'):
                directory.chmod(0o755)
            (target / 'web-bundle').mkdir(exist_ok=True)
            (target / '.prepared.json').write_text(json.dumps(identity) + '\n')
            # Atomic visibility: failed downloads/patches never leave an app directory.
            target.rename(app)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--volume', type=Path, default=Path('/prepared'))
    parser.add_argument('--archive', type=Path)
    args = parser.parse_args()
    prepare(ROOT, args.volume, os.environ['ROKBOT_PATCH_IMAGE'], args.archive)


if __name__ == '__main__':
    main()
