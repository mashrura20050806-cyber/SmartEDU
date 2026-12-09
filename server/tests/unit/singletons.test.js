
// Techniques: Equivalence Partitioning, Boundary Value Analysis (JWT secret 31/32 characters), Error Guessing.
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

// ---------- fakes for third-party packages ----------
const loggerCalls = [];
const fakeWinston = {
  lastOptions: null,
  createLogger(options) {
    fakeWinston.lastOptions = options;
    return {
      info: (message, meta) => loggerCalls.push(['info', message, meta]),
      warn: (message, meta) => loggerCalls.push(['warn', message, meta]),
      error: (message, meta) => loggerCalls.push(['error', message, meta]),
    };
  },
  format: {
    combine: (...parts) => parts,
    timestamp: () => 'timestamp',
    errors: () => 'errors',
    json: () => 'json',
  },
  transports: { Console: class FakeConsole {} },
};
class FakePrismaClient {
  constructor() { FakePrismaClient.created += 1; }
}
FakePrismaClient.created = 0;

const originalLoad = Module._load;
Module._load = function patchedLoad(request, ...rest) {
  if (request === 'winston') return fakeWinston;
  if (request === '@prisma/client') return { PrismaClient: FakePrismaClient };
  return originalLoad.call(this, request, ...rest);
};


const VALID_ENV = {
  NODE_ENV: 'test',
  PORT: '4100',
  DATABASE_URL: 'postgresql://localhost:5432/smartedu_test',
  JWT_SECRET: 'x'.repeat(40),
  JWT_EXPIRES_IN: '2h',
  CLIENT_URL: 'http://localhost:5173',
};
Object.assign(process.env, VALID_ENV);

const envPath = require.resolve('../../src/config/env');
const AppConfig = require('../../src/core/singletons/AppConfig');
const Logger = require('../../src/core/singletons/Logger');
const DatabaseConnection = require('../../src/core/singletons/DatabaseConnection');

// Loads config/env.js again with some variables changed, then restores everything.
function loadEnv(overrides = {}, remove = []) {
  const saved = { ...process.env };
  Object.assign(process.env, overrides);
  remove.forEach((key) => delete process.env[key]);
  delete require.cache[envPath];
  try {
    return require('../../src/config/env').env;
  } finally {
    process.env = saved;
    delete require.cache[envPath];
  }
}

// ---------- AppConfig ----------
test('AppConfig.getInstance: always returns the same instance', () => {
  AppConfig.instance = undefined;
  assert.equal(AppConfig.getInstance(), AppConfig.getInstance());
});

test('AppConfig.get: returns configured values (PORT is converted to a number)', () => {
  const config = AppConfig.getInstance();
  assert.equal(config.get('PORT'), 4100);
  assert.equal(config.get('NODE_ENV'), 'test');
  assert.equal(config.get('JWT_EXPIRES_IN'), '2h');
});

test('AppConfig.get: an unknown key throws', () => {
  assert.throws(() => AppConfig.getInstance().get('NOT_A_KEY'), /Unknown configuration key: NOT_A_KEY/);
});

test('AppConfig: calling the constructor directly is blocked after the instance exists', () => {
  AppConfig.getInstance();
  assert.throws(() => new AppConfig(), /Use AppConfig\.getInstance\(\)/);
});

// ---------- config/env.js (validation) ----------
test('env: a valid configuration is accepted and frozen', () => {
  const env = loadEnv();
  assert.equal(env.PORT, 4100);
  assert.equal(Object.isFrozen(env), true);
});

test('env: JWT_SECRET of 31 characters is rejected (Max- / Min-)', () => {
  assert.throws(() => loadEnv({ JWT_SECRET: 'x'.repeat(31) }), /JWT_SECRET must contain at least 32 characters/);
});

test('env: JWT_SECRET of 32 characters is accepted (Min)', () => {
  assert.equal(loadEnv({ JWT_SECRET: 'x'.repeat(32) }).JWT_SECRET.length, 32);
});

test('env: an empty DATABASE_URL is rejected', () => {
  assert.throws(() => loadEnv({ DATABASE_URL: '' }), /DATABASE_URL is required/);
});

test('env: a missing JWT_SECRET is rejected', () => {
  assert.throws(() => loadEnv({}, ['JWT_SECRET']), /Invalid server configuration/);
});

test('env: an unknown NODE_ENV is rejected', () => {
  assert.throws(() => loadEnv({ NODE_ENV: 'staging' }), /Invalid server configuration/);
});

test('env: a PORT of 0 is rejected and 1 is accepted (boundary)', () => {
  assert.throws(() => loadEnv({ PORT: '0' }), /PORT/);
  assert.equal(loadEnv({ PORT: '1' }).PORT, 1);
});

test('env: an invalid CLIENT_URL is rejected', () => {
  assert.throws(() => loadEnv({ CLIENT_URL: 'not a url' }), /CLIENT_URL/);
});

test('env: defaults are used for PORT, JWT_EXPIRES_IN and CLIENT_URL when they are missing', () => {
  const env = loadEnv({}, ['PORT', 'JWT_EXPIRES_IN', 'CLIENT_URL']);
  assert.equal(env.PORT, 4001);
  assert.equal(env.JWT_EXPIRES_IN, '8h');
  assert.equal(env.CLIENT_URL, 'http://localhost:5174');
});

// ---------- Logger ----------
test('Logger.getInstance: always returns the same instance', () => {
  Logger.instance = undefined;
  assert.equal(Logger.getInstance(), Logger.getInstance());
});

test('Logger: info, warn and error pass the message and metadata to the logger', () => {
  Logger.instance = undefined;
  loggerCalls.length = 0;
  const logger = Logger.getInstance();
  logger.info('started', { port: 4000 });
  logger.warn('slow request');
  logger.error('failed', { code: 'P2021' });
  assert.deepEqual(loggerCalls, [
    ['info', 'started', { port: 4000 }],
    ['warn', 'slow request', undefined],
    ['error', 'failed', { code: 'P2021' }],
  ]);
});

test('Logger: the default log level is info', () => {
  const saved = process.env.LOG_LEVEL;
  delete process.env.LOG_LEVEL;
  Logger.instance = undefined;
  Logger.getInstance();
  assert.equal(fakeWinston.lastOptions.level, 'info');
  if (saved !== undefined) process.env.LOG_LEVEL = saved;
});

test('Logger: LOG_LEVEL from the environment is used', () => {
  const saved = process.env.LOG_LEVEL;
  process.env.LOG_LEVEL = 'debug';
  Logger.instance = undefined;
  Logger.getInstance();
  assert.equal(fakeWinston.lastOptions.level, 'debug');
  if (saved === undefined) delete process.env.LOG_LEVEL; else process.env.LOG_LEVEL = saved;
});

test('Logger: writes to exactly one console transport', () => {
  Logger.instance = undefined;
  Logger.getInstance();
  const { transports } = fakeWinston.lastOptions;
  assert.equal(transports.length, 1);
  assert.ok(transports[0] instanceof fakeWinston.transports.Console);
});

test('Logger: calling the constructor directly is blocked after the instance exists', () => {
  Logger.getInstance();
  assert.throws(() => new Logger(), /Use Logger\.getInstance\(\)/);
});

// ---------- DatabaseConnection ----------
test('DatabaseConnection.getInstance: same instance and only one database client is created', () => {
  DatabaseConnection.instance = undefined;
  FakePrismaClient.created = 0;
  const first = DatabaseConnection.getInstance();
  const second = DatabaseConnection.getInstance();
  assert.equal(first, second);
  assert.equal(FakePrismaClient.created, 1);
});

test('DatabaseConnection.getClient: returns the same client every time', () => {
  DatabaseConnection.instance = undefined;
  const connection = DatabaseConnection.getInstance();
  assert.ok(connection.getClient() instanceof FakePrismaClient);
  assert.equal(connection.getClient(), connection.getClient());
});

test('DatabaseConnection: calling the constructor directly is blocked after the instance exists', () => {
  DatabaseConnection.getInstance();
  assert.throws(() => new DatabaseConnection(), /Use DatabaseConnection\.getInstance\(\)/);
});