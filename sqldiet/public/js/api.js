// Small helper for calling the server API
async function api(path, options = {}) {
  const res = await fetch(path, {
    method: options.method || 'GET',
    headers: { 'Content-Type': 'application/json' },
    body: options.body ? JSON.stringify(options.body) : undefined,
    credentials: 'same-origin',
  });
  let data = null;
  try { data = await res.json(); } catch { /* empty body */ }
  if (!res.ok) {
    const err = new Error((data && data.error) || 'אירעה שגיאה, נסו שוב');
    err.status = res.status;
    err.field = data && data.field;
    throw err;
  }
  return data;
}

const LABELS = {
  goal: { cut: 'חיטוב', bulk: 'מסה', maintain: 'שמירה על משקל' },
  tag: { milk: 'חלב', gluten: 'גלוטן', egg: 'ביצים', nuts: 'אגוזים', soy: 'סויה', fish: 'דגים', meat: 'בשר' },
  nutrient: {
    1008: 'אנרגיה', 1003: 'חלבון', 1004: 'שומן', 1005: 'פחמימות', 2000: 'סוכרים',
    1093: 'נתרן', 1079: 'סיבים תזונתיים', 1258: 'שומן רווי', 1253: 'כולסטרול',
  },
  unit: { g: 'ג\'', mg: 'מ"ג', kcal: 'קק"ל' },
  meal: { breakfast: 'ארוחת בוקר', lunch: 'ארוחת צהריים', dinner: 'ארוחת ערב', snack: 'נשנוש' },
  activity: {
    '1.2': 'יושבני', '1.375': 'פעילות קלה', '1.55': 'פעילות בינונית', '1.725': 'פעיל מאוד', '1.9': 'פעיל במיוחד',
  },
};

function fmt(n) {
  return Number(n).toLocaleString('he-IL');
}

// The browser's own date as YYYY-MM-DD (not UTC), so "today" matches the user's clock
function localDate(d = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
