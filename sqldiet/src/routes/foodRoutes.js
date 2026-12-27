const express = require('express');
const requireAuth = require('../middleware/requireAuth');
const foodService = require('../services/foodService');

const router = express.Router();

// Search is per user: it hides products with avoided tags or disliked keywords
router.get('/search', requireAuth, async (req, res, next) => {
  try {
    res.json(await foodService.search(req.session.userId, req.query.q));
  } catch (err) {
    next(err);
  }
});

// Brand comparison: the category list, and the best brands of one category
router.get('/categories', requireAuth, async (req, res, next) => {
  try {
    res.json(await foodService.getBigCategories());
  } catch (err) {
    next(err);
  }
});

router.get('/brands', requireAuth, async (req, res, next) => {
  try {
    res.json(await foodService.getBrandComparison(req.query.category));
  } catch (err) {
    next(err);
  }
});

module.exports = router;
