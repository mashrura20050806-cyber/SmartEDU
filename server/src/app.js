const cookieParser = require('cookie-parser');
const cors = require('cors');
const express = require('express');
const helmet = require('helmet');
const apiRoutes = require('./routes');
const notFound = require('./middleware/notFound');
const { apiLimiter } = require('./middleware/rateLimit');
const { env } = require('./config/env');
const errorHandler = require('./middleware/errorHandler');

const app = express();

app.disable('x-powered-by');
if (env.TRUST_PROXY) app.set('trust proxy', /^\d+$/.test(env.TRUST_PROXY) ? Number(env.TRUST_PROXY) : env.TRUST_PROXY);
app.use(helmet());
app.use(cors({ origin: env.CLIENT_URL, credentials: true }));
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());

app.use('/api/v1', apiLimiter);
app.use('/api/v1', apiRoutes);
app.use(notFound);
app.use(errorHandler);

module.exports = app;
