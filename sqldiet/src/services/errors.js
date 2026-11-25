// An error that should be shown to the user, with an HTTP status code.
class AppError extends Error {
  constructor(status, message, field = null) {
    super(message);
    this.status = status;
    this.field = field;
  }
}

module.exports = { AppError };
