// Meal log: validation and the daily summary.
const mealRepo = require('../repositories/mealRepository');
const suggestionRepo = require('../repositories/suggestionRepository');
const { AppError } = require('./errors');

const MEAL_TYPES = ['breakfast', 'lunch', 'dinner', 'snack'];

// Share of the daily calorie target that each meal gets, and which categories can be suggested for it
const MEAL_SHARE = { breakfast: 0.25, lunch: 0.35, dinner: 0.30, snack: 0.10 };
const SUITABLE_MEAL = { breakfast: 'breakfast', lunch: 'main', dinner: 'main', snack: 'snack' };
const SUGGESTION_LIMIT = 30;
const MIN_BUDGET_KCAL = 60;   // below this there is nothing sensible left to suggest

// '12,7,x,7' -> [12, 7]  (positive integers only, no duplicates, at most `max`)
function idList(value, max) {
  return [...new Set(String(value || '').split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0))]
    .slice(0, max);
}

// The browser sends its own local date, so "today" follows the user's clock and not the server's.
function validateDate(value) {
  const date = String(value || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) {
    throw new AppError(400, 'התאריך לא תקין', 'date');
  }
  const ms = Date.parse(date);
  const tomorrow = Date.now() + 36 * 60 * 60 * 1000;
  if (ms < Date.parse('2000-01-01') || ms > tomorrow) throw new AppError(400, 'התאריך לא תקין', 'date');
  return date;
}

async function getDay(userId, dateInput) {
  const date = validateDate(dateInput);
  const [items, meals, nutrients] = await Promise.all([
    mealRepo.getItems(userId, date),
    mealRepo.getMealTotals(userId, date),
    mealRepo.getIntakeVsTarget(userId, date),
  ]);
  return { date, items, meals, nutrients };
}

async function addItem(userId, input) {
  const date = validateDate(input.date);
  const foodId = Number(input.foodId);
  const grams = Math.round(Number(input.grams) * 10) / 10;
  const mealType = input.mealType;

  if (!Number.isInteger(foodId) || foodId <= 0) throw new AppError(400, 'יש לבחור מוצר', 'foodId');
  if (!MEAL_TYPES.includes(mealType)) throw new AppError(400, 'יש לבחור ארוחה', 'mealType');
  if (!(grams >= 1 && grams <= 3000)) throw new AppError(400, 'הכמות צריכה להיות בין 1 ל-3,000 גרם', 'grams');

  try {
    const logId = await mealRepo.insertItem(userId, { foodId, logDate: date, mealType, grams });
    return { logId };
  } catch (err) {
    if (err.code === 'ER_NO_REFERENCED_ROW_2') throw new AppError(404, 'המוצר לא נמצא', 'foodId');
    throw err;
  }
}

async function removeItem(userId, logIdInput) {
  const logId = Number(logIdInput);
  if (!Number.isInteger(logId) || logId <= 0 || !(await mealRepo.deleteItem(userId, logId))) {
    throw new AppError(404, 'הפריט לא נמצא ביומן');
  }
}

// One batch of suggestions for one meal. The browser walks through them one at a time and asks
// for the next batch with the products it has already shown and the categories the user skipped.
async function getSuggestions(userId, query) {
  const date = validateDate(query.date);
  const mealType = query.meal;
  if (!MEAL_TYPES.includes(mealType)) throw new AppError(400, 'יש לבחור ארוחה', 'meal');

  const budget = await suggestionRepo.getMealBudget(userId, date, mealType, MEAL_SHARE[mealType]);
  if (!budget) throw new AppError(404, 'המשתמש לא נמצא');
  const kcalBudget = Math.round(budget.kcal_budget);
  const summary = {
    mealType,
    mealShare: MEAL_SHARE[mealType],
    kcalBudget,
    mealEatenKcal: Math.round(budget.meal_eaten_kcal),
    proteinLeftG: Math.max(Math.round(budget.target_protein_g - budget.day_eaten_protein_g), 0),
  };
  if (kcalBudget < MIN_BUDGET_KCAL) return { budget: summary, items: [] };

  const items = await suggestionRepo.findCandidates({
    userId,
    logDate: date,
    suitableMeal: SUITABLE_MEAL[mealType],
    kcalBudget,
    mealShare: MEAL_SHARE[mealType],
    skipCategories: idList(query.skipCategories, 100),
    skipFoods: idList(query.skipFoods, 300),
    limit: SUGGESTION_LIMIT,
  });
  return { budget: summary, items };
}

module.exports = { validateDate, getDay, addItem, removeItem, getSuggestions, MEAL_TYPES };
