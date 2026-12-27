// Product search: turns what the user typed into a FULLTEXT boolean query.
const foodRepo = require('../repositories/foodRepository');
const { AppError } = require('./errors');

// InnoDB FULLTEXT ignores words shorter than 3 letters and these default stopwords
const STOPWORDS = new Set([
  'ABOUT', 'ARE', 'COM', 'FOR', 'FROM', 'HOW', 'THAT', 'THE', 'THIS', 'WAS', 'WHAT',
  'WHEN', 'WHERE', 'WHO', 'WILL', 'WITH', 'UND', 'WWW',
]);
const MAX_WORDS = 6;
const RESULT_LIMIT = 20;

// 'greek yogurt' -> '+GREEK* +YOGURT*'  (every word must appear, as a word or a word prefix)
function toBooleanQuery(text) {
  const words = String(text || '')
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
  const unique = [...new Set(words)].slice(0, MAX_WORDS);
  return unique.map((w) => `+${w}*`).join(' ');
}

async function search(userId, text) {
  if (/[֐-׿]/.test(String(text || ''))) {
    throw new AppError(400, 'שמות המוצרים באנגלית, נסו לחפש באנגלית', 'q');
  }
  const booleanQuery = toBooleanQuery(text);
  if (!booleanQuery) {
    throw new AppError(400, 'יש להקליד לפחות מילה אחת באורך 3 אותיות ומעלה', 'q');
  }
  return foodRepo.searchForUser(userId, booleanQuery, RESULT_LIMIT);
}

async function getBrandComparison(categoryInput) {
  const categoryId = Number(categoryInput);
  if (!Number.isInteger(categoryId) || categoryId <= 0) throw new AppError(400, 'יש לבחור קטגוריה', 'category');
  return foodRepo.compareBrands(categoryId);
}

module.exports = {
  search, toBooleanQuery, getBrandComparison, getBigCategories: foodRepo.getBigCategories,
};
