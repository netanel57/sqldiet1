const express = require('express');
const requireAuth = require('../middleware/requireAuth');
const userService = require('../services/userService');

const router = express.Router();

router.get('/', requireAuth, async (req, res, next) => {
  try {
    res.json(await userService.getDashboard(req.session.userId));
  } catch (err) {
    next(err);
  }
});

module.exports = router;
