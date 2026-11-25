const { AppError } = require('../services/errors');

// eslint-disable-next-line no-unused-vars
module.exports = function errorHandler(err, req, res, next) {
  if (err instanceof AppError) {
    return res.status(err.status).json({ error: err.message, field: err.field });
  }
  console.error(err);
  res.status(500).json({ error: 'אירעה שגיאה בשרת, נסו שוב' });
};
