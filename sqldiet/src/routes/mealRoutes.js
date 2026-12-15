const express = require('express');
const requireAuth = require('../middleware/requireAuth');
const mealService = require('../services/mealService');

const router = express.Router();
router.use(requireAuth);

// One day: logged items, calories per meal, and intake vs target per nutrient
router.get('/', async (req, res, next) => {
  try {
    res.json(await mealService.getDay(req.session.userId, req.query.date));
  } catch (err) {
    next(err);
  }
});

// "What should I eat now?": ?date=&meal=&skipCategories=1,2&skipFoods=3,4
router.get('/suggestions', async (req, res, next) => {
  try {
    res.json(await mealService.getSuggestions(req.session.userId, req.query));
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req, res, next) => {
  try {
    res.status(201).json(await mealService.addItem(req.session.userId, req.body));
  } catch (err) {
    next(err);
  }
});

router.delete('/:logId', async (req, res, next) => {
  try {
    await mealService.removeItem(req.session.userId, req.params.logId);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
