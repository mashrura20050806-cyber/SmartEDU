require('dotenv').config();
const app = require('./app');
const { env } = require('./config/env');
const DatabaseConnection = require('./core/singletons/DatabaseConnection');
const Logger = require('./core/singletons/Logger');

const { DEFAULT_PERMISSIONS, ROLES } = require('./config/defaultPermissions');
const dueSoonService = require('./services/dueSoon.service');

const logger = Logger.getInstance();

/** Adds permission rows that don't exist yet (e.g. new modules) without overwriting admin changes. */
async function ensureDefaultPermissions() {
  try {
    const data = Object.entries(DEFAULT_PERMISSIONS).flatMap(([module, byRole]) => ROLES.map((role) => ({
      role,
      module,
      canView: byRole[role].includes('V'),
      canWrite: byRole[role].includes('W'),
      canModify: byRole[role].includes('M'),
    })));
    const result = await DatabaseConnection.getInstance().getClient().permission.createMany({ data, skipDuplicates: true });
    if (result.count) logger.info(`Added ${result.count} missing default permission rows.`);
  } catch (error) {
    logger.warn('Could not verify default permissions (is the database up and migrated?)', { error: error.message });
  }
}

/** Daily housekeeping: old notifications are removed so school-wide notices do not pile up forever. */
async function runMaintenance() {
  try {
    const { removed } = await require('./services/notification.service').purgeOld();
    if (removed) logger.info(`Removed ${removed} old notifications.`);
  } catch (error) {
    logger.warn('Maintenance run failed', { error: error.message });
  }
}

const server = app.listen(env.PORT, () => {
  logger.info(`SmartEDU API listening on port ${env.PORT}`);
  ensureDefaultPermissions();
  dueSoonService.start();
  runMaintenance();
  setInterval(runMaintenance, 24 * 60 * 60 * 1000).unref();
});

async function shutdown(signal) {
  logger.info(`${signal} received; closing server`);
  dueSoonService.stop();
  server.close(async (error) => {
    if (error) {
      logger.error('HTTP server shutdown failed', { error });
      process.exitCode = 1;
    }
    await DatabaseConnection.getInstance().getClient().$disconnect();
    process.exit();
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
