const path = require('path');
const express = require('express');
const session = require('express-session');
const config = require('./src/config');
const authRoutes = require('./src/routes/authRoutes');
const meRoutes = require('./src/routes/meRoutes');
const lookupRoutes = require('./src/routes/lookupRoutes');
const foodRoutes = require('./src/routes/foodRoutes');
const mealRoutes = require('./src/routes/mealRoutes');
const errorHandler = require('./src/middleware/errorHandler');

const app = express();

app.use(express.json());
app.use(session({
  secret: config.sessionSecret,
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', maxAge: 1000 * 60 * 60 * 24 * 7 },
}));

app.use('/api/auth', authRoutes);
app.use('/api/me', meRoutes);
app.use('/api/lookups', lookupRoutes);
app.use('/api/foods', foodRoutes);
app.use('/api/meals', mealRoutes);
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));

app.use(errorHandler);

app.listen(config.port, () => {
  console.log(`SQLdiet is running on http://localhost:${config.port}`);
});
