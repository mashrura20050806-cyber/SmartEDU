const test = require('node:test');
const assert = require('node:assert/strict');
const DashboardFactory = require('../../src/core/factories/DashboardFactory');
const { BaseDashboard } = DashboardFactory;
const { ROLES } = require('../../src/config/roles');
const { MODULES, ACTION_FIELDS } = require('../../src/config/modules');

test('there is a dashboard for every role', () => {
  assert.deepEqual([...DashboardFactory.supportedRoles()].sort(), [...ROLES].sort());
});

test('describe() returns a headline and widgets sorted by priority', () => {
  for (const role of ROLES) {
    const { role: described, headline, widgets } = DashboardFactory.describe(role);
    assert.equal(described, role);
    assert.ok(headline.title && headline.subtitle);
    assert.ok(widgets.length > 0, `${role} has no widgets`);
    assert.deepEqual(widgets.map((w) => w.priority), [...widgets.map((w) => w.priority)].sort((a, b) => a - b));
    for (const widget of widgets) {
      assert.ok(MODULES.includes(widget.module), `${widget.id}: unknown module ${widget.module}`);
      assert.ok(Object.hasOwn(ACTION_FIELDS, widget.action), `${widget.id}: unknown action ${widget.action}`);
    }
  }
});

test('an unsupported role is rejected instead of producing a half-built dashboard', () => {
  assert.throws(() => DashboardFactory.create('JANITOR'), /No dashboard is registered for role: JANITOR/);
});

test('the abstract base cannot be instantiated and must be subclassed with getWidgets()', () => {
  assert.throws(() => new BaseDashboard('STUDENT'), /abstract/);
  class Incomplete extends BaseDashboard {}
  assert.throws(() => new Incomplete('STUDENT').describe(), /must implement getWidgets/);
});

test('widgets with an invalid module or action are dropped rather than shipped broken', () => {
  class Odd extends BaseDashboard {
    getWidgets() {
      return [
        { id: 'ok', module: 'NOTICE', action: 'view', priority: 2 },
        { id: 'bad-module', module: 'NOPE', action: 'view', priority: 1 },
        { id: 'bad-action', module: 'NOTICE', action: 'delete', priority: 3 },
      ];
    }
  }
  assert.deepEqual(new Odd('STUDENT').describe().widgets.map((w) => w.id), ['ok']);
});

test("a student's dashboard never offers write or modify widgets", () => {
  const { widgets } = DashboardFactory.describe('STUDENT');
  assert.ok(widgets.every((widget) => widget.action === 'view'));
});
