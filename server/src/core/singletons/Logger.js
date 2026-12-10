const { createLogger, format, transports } = require('winston');

/**
 * Tests deliberately trigger errors (a missing table, an unexpected 500) to check the error handler, and the
 * expected log lines drown out real failures. Under `node --test` (or NODE_ENV=test) the console stays quiet;
 * set LOG_IN_TESTS=true to see them while debugging.
 */
const isTestRun = () => (process.env.NODE_ENV === 'test' || Boolean(process.env.NODE_TEST_CONTEXT))
  && process.env.LOG_IN_TESTS !== 'true';

class Logger {
  static instance;

  constructor() {
    if (Logger.instance) throw new Error('Use Logger.getInstance().');
    this.logger = createLogger({
      level: process.env.LOG_LEVEL || 'info',
      format: format.combine(format.timestamp(), format.errors({ stack: true }), format.json()),
      transports: [new transports.Console({ silent: isTestRun() })],
    });
  }

  static getInstance() {
    if (!Logger.instance) Logger.instance = new Logger();
    return Logger.instance;
  }

  info(message, meta) {
    this.logger.info(message, meta);
  }

  warn(message, meta) {
    this.logger.warn(message, meta);
  }

  error(message, meta) {
    this.logger.error(message, meta);
  }
}

Logger.isTestRun = isTestRun;

module.exports = Logger;