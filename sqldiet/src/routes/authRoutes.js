const express = require('express');
const userService = require('../services/userService');

const router = express.Router();

router.post('/register', async (req, res, next) => {
  try {
    const user = await userService.register(req.body);
    req.session.userId = user.userId;
    res.status(201).json({ ok: true, name: user.name });
  } catch (err) {
    next(err);
  }
});

router.post('/login', async (req, res, next) => {
  try {
    const user = await userService.login(req.body.email, req.body.password);
    req.session.userId = user.userId;
    res.json({ ok: true, name: user.name });
  } catch (err) {
    next(err);
  }
});

router.post('/logout', (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

module.exports = router;
