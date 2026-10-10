import test from 'node:test';
import assert from 'node:assert/strict';
import { launchSteps } from './firstRun';

test('a fresh install onboards, and what\'s new waits', () => {
  assert.deepEqual(launchSteps({ onboarded: false, whatsNewSeen: null, folderCount: 0, version: '0.4.0' }), { onboard: true, markOnboarded: false, whatsNew: false });
});

test('someone who already has folders is never onboarded, but sees what\'s new once', () => {
  assert.deepEqual(launchSteps({ onboarded: false, whatsNewSeen: null, folderCount: 3, version: '0.4.0' }), { onboard: false, markOnboarded: true, whatsNew: true });
});

test('after an update, what\'s new shows once', () => {
  assert.deepEqual(launchSteps({ onboarded: true, whatsNewSeen: '0.3.0', folderCount: 3, version: '0.4.0' }), { onboard: false, markOnboarded: false, whatsNew: true });
  assert.deepEqual(launchSteps({ onboarded: true, whatsNewSeen: '0.4.0', folderCount: 3, version: '0.4.0' }), { onboard: false, markOnboarded: false, whatsNew: false });
});
