const test = require('node:test');
const assert = require('node:assert/strict');
const hub = require('../../src/services/notificationHub');
const { NotificationHub } = hub;

const fakeRes = () => ({ chunks: [], write(chunk) { this.chunks.push(chunk); return true; } });
const deadRes = () => ({ write() { throw new Error('socket closed'); } });

test('a frame is a named SSE event with JSON data and a blank line terminator', () => {
  const res = fakeRes();
  assert.equal(NotificationHub.frame(res, 'notification', { id: 'n1', title: 'Hi "there"' }), true);
  assert.equal(res.chunks[0], 'event: notification\ndata: {"id":"n1","title":"Hi \\"there\\""}\n\n');
});

test('a frame to a closed socket reports failure instead of throwing', () => {
  assert.equal(NotificationHub.frame(deadRes(), 'x', {}), false);
});

test('publish reaches every open tab of that user and nobody else', () => {
  const local = new NotificationHub();
  const tabA = fakeRes(); const tabB = fakeRes(); const other = fakeRes();
  local.subscribe('alice', tabA); local.subscribe('alice', tabB); local.subscribe('bob', other);
  assert.equal(local.publish('alice', 'notification', { id: 1 }), 2);
  assert.equal(tabA.chunks.length, 1);
  assert.equal(tabB.chunks.length, 1);
  assert.equal(other.chunks.length, 0, 'bob must never receive alice\'s notification');
  local.stopHeartbeat();
});

test('publishing to someone who is not connected reaches nobody and does not throw', () => {
  const local = new NotificationHub();
  assert.equal(local.publish('ghost', 'notification', {}), 0);
});

test('unsubscribing removes only that connection, and the user entry once the last tab closes', () => {
  const local = new NotificationHub();
  const first = fakeRes(); const second = fakeRes();
  const closeFirst = local.subscribe('alice', first);
  local.subscribe('alice', second);
  assert.equal(local.connectionCount('alice'), 2);
  closeFirst();
  assert.equal(local.connectionCount('alice'), 1);
  assert.equal(local.publish('alice', 'x', {}), 1);
  local.unsubscribe('alice', second);
  assert.equal(local.connectionCount('alice'), 0);
  assert.equal(local.connectionCount(), 0);
  assert.equal(local.heartbeat, null, 'the heartbeat stops when nobody is connected');
});

test('a dead connection is dropped on the next publish while live ones still receive it', () => {
  const local = new NotificationHub();
  const live = fakeRes();
  local.subscribe('alice', deadRes());
  local.subscribe('alice', live);
  assert.equal(local.publish('alice', 'notification', {}), 1);
  assert.equal(local.connectionCount('alice'), 1);
  local.stopHeartbeat();
});

test('the heartbeat starts with the first connection and is shared by all of them', () => {
  const local = new NotificationHub();
  assert.equal(local.heartbeat, null);
  local.subscribe('a', fakeRes());
  const timer = local.heartbeat;
  assert.ok(timer);
  local.subscribe('b', fakeRes());
  assert.equal(local.heartbeat, timer, 'one timer, not one per connection');
  local.stopHeartbeat();
});

test('connectionCount() with no argument totals every user', () => {
  const local = new NotificationHub();
  local.subscribe('a', fakeRes()); local.subscribe('a', fakeRes()); local.subscribe('b', fakeRes());
  assert.equal(local.connectionCount(), 3);
  local.stopHeartbeat();
});
