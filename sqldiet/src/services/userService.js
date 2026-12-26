// Business logic for registration, login and the user's profile.
const bcrypt = require('bcryptjs');
const db = require('../db');
const userRepo = require('../repositories/userRepository');
const lookupRepo = require('../repositories/lookupRepository');
const compareRepo = require('../repositories/compareRepository');
const { validateDate } = require('./mealService');
const { AppError } = require('./errors');

const ACTIVITY_LEVELS = [
  { factor: 1.2,   key: 'sedentary' },
  { factor: 1.375, key: 'light' },
  { factor: 1.55,  key: 'moderate' },
  { factor: 1.725, key: 'active' },
  { factor: 1.9,   key: 'very_active' },
];

// Which tags each diet style avoids
const DIET_TAGS = {
  none: [],
  pescatarian: ['meat'],
  vegetarian: ['meat', 'fish'],
  vegan: ['meat', 'fish', 'milk', 'egg'],
};

const ALLERGY_TAGS = ['milk', 'gluten', 'egg', 'nuts', 'soy', 'fish'];
const ALL_TAGS = [...new Set([...ALLERGY_TAGS, 'meat'])];
const MAX_DISLIKES = 15;

// Dislikes are stored uppercase, 2 to 50 characters, so they match the USDA names and ingredients
function cleanKeyword(value) {
  const keyword = String(value || '').trim().toUpperCase();
  return keyword.length >= 2 && keyword.length <= 50 ? keyword : null;
}

function ageFrom(birthDate) {
  const b = new Date(birthDate);
  const now = new Date();
  let age = now.getFullYear() - b.getFullYear();
  const m = now.getMonth() - b.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < b.getDate())) age--;
  return age;
}

function validateRegistration(input) {
  const name = String(input.name || '').trim();
  const email = String(input.email || '').trim().toLowerCase();
  const password = String(input.password || '');
  const gender = input.gender;
  const birthDate = String(input.birthDate || '');
  const heightCm = Number(input.heightCm);
  const weightKg = Number(input.weightKg);
  const activityFactor = Number(input.activityFactor);
  const goalId = Number(input.goalId);
  const diet = input.diet || 'none';
  const allergies = Array.isArray(input.allergies) ? input.allergies : [];
  const dislikes = Array.isArray(input.dislikes) ? input.dislikes : [];

  if (name.length < 2 || name.length > 50) throw new AppError(400, 'השם צריך להיות באורך 2 עד 50 תווים', 'name');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 100) throw new AppError(400, 'כתובת המייל לא תקינה', 'email');
  if (password.length < 8) throw new AppError(400, 'הסיסמה צריכה להכיל לפחות 8 תווים', 'password');
  if (!['male', 'female'].includes(gender)) throw new AppError(400, 'יש לבחור מגדר', 'gender');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birthDate) || Number.isNaN(Date.parse(birthDate))) throw new AppError(400, 'תאריך הלידה לא תקין', 'birthDate');
  const age = ageFrom(birthDate);
  if (age < 16 || age > 100) throw new AppError(400, 'האפליקציה מיועדת לגילאי 16 עד 100', 'birthDate');
  if (!(heightCm >= 120 && heightCm <= 230)) throw new AppError(400, 'הגובה צריך להיות בין 120 ל-230 ס"מ', 'heightCm');
  if (!(weightKg >= 35 && weightKg <= 250)) throw new AppError(400, 'המשקל צריך להיות בין 35 ל-250 ק"ג', 'weightKg');
  if (!ACTIVITY_LEVELS.some((a) => a.factor === activityFactor)) throw new AppError(400, 'יש לבחור רמת פעילות', 'activityFactor');
  if (!Number.isInteger(goalId) || goalId <= 0) throw new AppError(400, 'יש לבחור מטרה', 'goalId');
  if (!(diet in DIET_TAGS)) throw new AppError(400, 'סגנון התזונה לא מוכר', 'diet');
  if (allergies.some((a) => !ALLERGY_TAGS.includes(a))) throw new AppError(400, 'אלרגיה לא מוכרת', 'allergies');

  const cleanDislikes = [...new Set(dislikes.map(cleanKeyword).filter(Boolean))];
  if (cleanDislikes.length > MAX_DISLIKES) throw new AppError(400, 'אפשר להוסיף עד 15 מזונות לא אהובים', 'dislikes');

  return {
    name, email, password, gender, birthDate, heightCm, weightKg, activityFactor, goalId,
    avoidedTagNames: [...new Set([...DIET_TAGS[diet], ...allergies])],
    dislikes: cleanDislikes,
  };
}

// Creates the user, the avoided tags, the disliked keywords and the first weigh-in
// in a single transaction: either everything is saved or nothing is.
async function register(input) {
  const data = validateRegistration(input);

  // The goal must exist in the goal table (the form lists goals from there too)
  if (!(await lookupRepo.goalExists(data.goalId))) {
    throw new AppError(400, 'יש לבחור מטרה', 'goalId');
  }

  if (await userRepo.findByEmail(data.email)) {
    throw new AppError(409, 'כבר קיים חשבון עם המייל הזה', 'email');
  }
  const passwordHash = await bcrypt.hash(data.password, 10);

  try {
    return await db.withTransaction(async (conn) => {
      const userId = await userRepo.insertUser(conn, { ...data, passwordHash });
      const tagIds = await lookupRepo.getTagIdsByNames(data.avoidedTagNames, conn);
      await userRepo.insertAvoidedTags(conn, userId, tagIds);
      await userRepo.insertDislikedKeywords(conn, userId, data.dislikes);
      await userRepo.insertWeight(conn, userId, data.weightKg);
      return { userId, name: data.name };
    });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') throw new AppError(409, 'כבר קיים חשבון עם המייל הזה', 'email');
    throw err;
  }
}

async function login(emailInput, password) {
  const email = String(emailInput || '').trim().toLowerCase();
  const user = await userRepo.findByEmail(email);
  const ok = user && (await bcrypt.compare(String(password || ''), user.password_hash));
  if (!ok) throw new AppError(401, 'המייל או הסיסמה שגויים');
  return { userId: user.user_id, name: user.name };
}

async function getDashboard(userId) {
  const profile = await userRepo.getProfileWithTarget(userId);
  if (!profile) throw new AppError(404, 'המשתמש לא נמצא');
  const [avoidedTags, dislikes] = await Promise.all([
    userRepo.getAvoidedTagNames(userId),
    userRepo.getDislikedKeywords(userId),
  ]);
  return { ...profile, avoidedTags, dislikes };
}

// The dashboard switches: turn one avoided tag on or off. Returns the new list.
async function setAvoidedTag(userId, tagName, avoided) {
  if (!ALL_TAGS.includes(tagName)) throw new AppError(400, 'תגית לא מוכרת');
  if (avoided) await userRepo.addAvoidedTag(userId, tagName);
  else await userRepo.removeAvoidedTag(userId, tagName);
  return userRepo.getAvoidedTagNames(userId);
}

async function addDislike(userId, value) {
  const keyword = cleanKeyword(value);
  if (!keyword) throw new AppError(400, 'מזון לא אהוב צריך להיות באורך 2 עד 50 תווים', 'keyword');
  if (/[\u0590-\u05FF]/.test(keyword)) throw new AppError(400, 'שמות המוצרים באנגלית, נא לכתוב באנגלית', 'keyword');
  const current = await userRepo.getDislikedKeywords(userId);
  if (!current.includes(keyword) && current.length >= MAX_DISLIKES) {
    throw new AppError(400, `אפשר להוסיף עד ${MAX_DISLIKES} מזונות לא אהובים`, 'keyword');
  }
  await userRepo.addDislikedKeyword(userId, keyword);
  return userRepo.getDislikedKeywords(userId);
}

async function removeDislike(userId, value) {
  const keyword = cleanKeyword(value);
  if (keyword) await userRepo.removeDislikedKeyword(userId, keyword);
  return userRepo.getDislikedKeywords(userId);
}

// "You vs people like you": body and nutrition next to real people from the CDC NHANES survey
async function getComparison(userId) {
  const [body, averages, onTarget] = await Promise.all([
    compareRepo.getBodyComparison(userId),
    compareRepo.getPeersAverage(userId),
    compareRepo.getPeersOnTarget(userId),
  ]);
  return { body, averages, onTarget };
}

// Today's weigh-in. The daily target follows it, because the view uses the latest weight.
async function addWeight(userId, input) {
  const date = validateDate(input.date);
  const weightKg = Number(input.weightKg);
  if (!(weightKg >= 35 && weightKg <= 250)) throw new AppError(400, 'המשקל צריך להיות בין 35 ל-250 ק"ג', 'weightKg');
  await userRepo.saveWeight(userId, date, weightKg);
}

module.exports = {
  addWeight, getWeightProgress: userRepo.getWeightProgress,
  getComparison,
  register, login, getDashboard, setAvoidedTag, addDislike, removeDislike,
  ACTIVITY_LEVELS, ALLERGY_TAGS, DIET_TAGS,
};
