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

// "You vs people like you"
router.get('/compare', requireAuth, async (req, res, next) => {
  try {
    res.json(await userService.getComparison(req.session.userId));
  } catch (err) {
    next(err);
  }
});

// Weight progress: read the weeks, add today's weigh-in
router.get('/weight', requireAuth, async (req, res, next) => {
  try {
    res.json(await userService.getWeightProgress(req.session.userId));
  } catch (err) {
    next(err);
  }
});

router.post('/weight', requireAuth, async (req, res, next) => {
  try {
    await userService.addWeight(req.session.userId, req.body);
    res.status(201).json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// Dashboard switches: PUT turns a tag on (avoid it), DELETE turns it off
router.put('/avoided-tags/:tag', requireAuth, async (req, res, next) => {
  try {
    res.json(await userService.setAvoidedTag(req.session.userId, req.params.tag, true));
  } catch (err) {
    next(err);
  }
});

router.delete('/avoided-tags/:tag', requireAuth, async (req, res, next) => {
  try {
    res.json(await userService.setAvoidedTag(req.session.userId, req.params.tag, false));
  } catch (err) {
    next(err);
  }
});

router.post('/dislikes', requireAuth, async (req, res, next) => {
  try {
    res.status(201).json(await userService.addDislike(req.session.userId, req.body.keyword));
  } catch (err) {
    next(err);
  }
});

router.delete('/dislikes/:keyword', requireAuth, async (req, res, next) => {
  try {
    res.json(await userService.removeDislike(req.session.userId, req.params.keyword));
  } catch (err) {
    next(err);
  }
});

module.exports = router;
