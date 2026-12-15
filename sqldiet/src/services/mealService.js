// Meal log: validation and the daily summary.
const mealRepo = require('../repositories/mealRepository');
const { AppError } = require('./errors');

const MEAL_TYPES = ['breakfast', 'lunch', 'dinner', 'snack'];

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

module.exports = { getDay, addItem, removeItem, MEAL_TYPES };
