import assert from 'node:assert/strict';
import test from 'node:test';
import { boxStatusForDevice, repairedViewerPage, withoutH264Probe } from '../server/vnc.mjs';

const socketOf = page => new URL(new URL(page, 'http://host').searchParams.get('path'), new URL(page, 'http://host')).pathname;

test('a viewer page whose socket path lost its slash is sent back with a path noVNC can reach', () => {
  const stripped = '/vnc/fork/vnc.html?path=vnc%2Ffork%2Fwebsockify%3Ftoken%3D9%26ticket%3Dabc&ticket=abc&view_only=false';
  assert.equal(socketOf(stripped), '/vnc/fork/vnc/fork/websockify');
  const repaired = repairedViewerPage(stripped);
  assert.equal(socketOf(repaired), '/vnc/fork/websockify');
  const query = new URL(repaired, 'http://host').searchParams;
  assert.equal(query.get('path'), '/vnc/fork/websockify?token=9&ticket=abc');
  assert.equal(query.get('ticket'), 'abc');
  assert.equal(query.get('view_only'), 'false');
  assert.equal(repairedViewerPage(repaired), null, 'the repaired page is served, not redirected again');
});

test('every other viewer request is left alone', () => {
  for (const url of [
    '/vnc/fork/vnc.html?path=%2Fvnc%2Ffork%2Fwebsockify%3Ftoken%3D9',
    '/vnc/desktop/vnc.html?path=websockify', '/vnc/desktop/vnc.html', '/vnc/fork/app/ui.js?path=vnc/fork/websockify',
    '/vnc/fork/websockify?path=vnc/fork/websockify', '/vnc/fork/vnc.html?path=%2F%2Fevil.example%2Fvnc%2Ffork%2Fwebsockify', undefined,
  ]) assert.equal(repairedViewerPage(url), null, String(url));
});

test('only the native Android app sees an unopened desktop as stopped, the state it wakes', () => {
  const absent = { agentId: 'a', state: 'absent', vncUrl: null };
  assert.deepEqual(boxStatusForDevice(absent, { bundleId: 'dev.rokbot.app' }), { ...absent, state: 'stopped' });
  for (const device of [{ bundleId: 'dev.rokbot.local' }, { bundleId: null }, null]) assert.equal(boxStatusForDevice(absent, device), absent);
  const running = { agentId: 'a', state: 'running', vncUrl: 'http://box' };
  assert.equal(boxStatusForDevice(running, { bundleId: 'dev.rokbot.app' }), running);
});

test('the viewer page hides the H.264 decoder before any noVNC module can probe it', () => {
  const page = withoutH264Probe('<!DOCTYPE html><html><head lang="en"><script type="module" src="app/ui.js"></script></head></html>');
  assert.ok(page.startsWith('<!DOCTYPE html><html><head lang="en"><script>'));
  const window = { VideoDecoder: class {} };
  new Function('window', /<script>(.*?)<\/script>/.exec(page)[1])(window);
  assert.equal('VideoDecoder' in window, false);
});
