const express = require('express');
const lookupRepo = require('../repositories/lookupRepository');

const router = express.Router();

// Goals come from the database so the form always matches the goal table
router.get('/goals', async (req, res, next) => {
  try {
    res.json(await lookupRepo.getGoals());
  } catch (err) {
    next(err);
  }
});

router.get('/tags', async (req, res, next) => {
  try {
    res.json(await lookupRepo.getTags());
  } catch (err) {
    next(err);
  }
});

router.get('/nutrients', async (req, res, next) => {
  try {
    res.json(await lookupRepo.getNutrients());
  } catch (err) {
    next(err);
  }
});

router.get('/stats', async (req, res, next) => {
  try {
    res.json(await lookupRepo.getStats());
  } catch (err) {
    next(err);
  }
});

module.exports = router;
