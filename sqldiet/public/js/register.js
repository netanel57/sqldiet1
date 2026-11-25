const form = document.getElementById('wizard');
const steps = [...form.querySelectorAll('.step')];
const bars = [...form.querySelectorAll('.steps span')];
const errorBox = document.getElementById('error');
const backBtn = document.getElementById('back');
const nextBtn = document.getElementById('next');
const dislikes = [];
let current = 0;

// ---------- goals come from the database ----------
const GOAL_TEXT = {
  cut: (g) => `${Math.abs(g.daily_kcal_adjustment)} קלוריות פחות מההוצאה היומית`,
  bulk: (g) => `${g.daily_kcal_adjustment} קלוריות יותר מההוצאה היומית`,
  maintain: () => 'בדיוק לפי ההוצאה היומית',
};

api('/api/lookups/goals').then((goals) => {
  document.getElementById('goals').innerHTML = goals.map((g) => `
    <label class="choice">
      <input type="radio" name="goalId" value="${g.goal_id}">
      <span class="title">${LABELS.goal[g.name] || g.name}</span>
      <span class="desc">${GOAL_TEXT[g.name] ? GOAL_TEXT[g.name](g) : ''}</span>
      <span class="desc">${g.protein_g_per_kg} גרם חלבון לכל ק"ג</span>
    </label>`).join('');
}).catch(() => showError('לא הצלחנו לטעון את המטרות, רעננו את הדף'));

// ---------- disliked foods ----------
const dislikeInput = document.getElementById('dislikeInput');
const dislikeList = document.getElementById('dislikeList');

function renderDislikes() {
  dislikeList.innerHTML = dislikes.map((k, i) => `
    <span class="chip static"><span class="ltr">${k}</span>
      <button type="button" class="x" data-i="${i}" aria-label="הסרה">×</button></span>`).join('');
  dislikeList.style.marginTop = dislikes.length ? '10px' : '0';
}
dislikeInput.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  e.preventDefault();
  const v = dislikeInput.value.trim().toUpperCase();
  if (v.length >= 2 && !dislikes.includes(v) && dislikes.length < 15) dislikes.push(v);
  dislikeInput.value = '';
  renderDislikes();
});
dislikeList.addEventListener('click', (e) => {
  if (!e.target.matches('.x')) return;
  dislikes.splice(Number(e.target.dataset.i), 1);
  renderDislikes();
});

// ---------- validation per step ----------
function val(name) {
  const el = form.elements[name];
  return el ? el.value : '';
}
function checked(name) {
  const el = form.querySelector(`input[name="${name}"]:checked`);
  return el ? el.value : '';
}
function markInvalid(id) {
  const el = document.getElementById(id);
  if (el) { el.classList.add('invalid'); el.focus(); }
}

function validateStep(i) {
  form.querySelectorAll('.invalid').forEach((el) => el.classList.remove('invalid'));
  if (i === 0) {
    if (val('name').trim().length < 2) { markInvalid('name'); return 'מה השם שלך?'; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val('email').trim())) { markInvalid('email'); return 'כתובת המייל לא תקינה'; }
    if (val('password').length < 8) { markInvalid('password'); return 'הסיסמה צריכה להכיל לפחות 8 תווים'; }
  }
  if (i === 1) {
    if (!checked('gender')) return 'יש לבחור מגדר';
    if (!val('birthDate')) { markInvalid('birthDate'); return 'יש להזין תאריך לידה'; }
    const h = Number(val('heightCm'));
    if (!(h >= 120 && h <= 230)) { markInvalid('heightCm'); return 'הגובה צריך להיות בין 120 ל-230 ס"מ'; }
    const w = Number(val('weightKg'));
    if (!(w >= 35 && w <= 250)) { markInvalid('weightKg'); return 'המשקל צריך להיות בין 35 ל-250 ק"ג'; }
  }
  if (i === 2) {
    if (!checked('goalId')) return 'יש לבחור מטרה';
    if (!checked('activityFactor')) return 'יש לבחור רמת פעילות';
  }
  return null;
}

// ---------- navigation ----------
function showError(msg) {
  errorBox.textContent = msg;
  errorBox.classList.toggle('show', Boolean(msg));
}

function show(i) {
  current = i;
  steps.forEach((s, idx) => s.classList.toggle('active', idx === i));
  bars.forEach((b, idx) => b.classList.toggle('done', idx <= i));
  backBtn.style.visibility = i === 0 ? 'hidden' : 'visible';
  nextBtn.textContent = i === steps.length - 1 ? 'לחישוב היעד שלי' : 'המשך';
  showError('');
}

backBtn.addEventListener('click', () => show(Math.max(0, current - 1)));

nextBtn.addEventListener('click', async () => {
  const problem = validateStep(current);
  if (problem) return showError(problem);
  if (current < steps.length - 1) return show(current + 1);

  const body = {
    name: val('name'),
    email: val('email'),
    password: val('password'),
    gender: checked('gender'),
    birthDate: val('birthDate'),
    heightCm: Number(val('heightCm')),
    weightKg: Number(val('weightKg')),
    goalId: Number(checked('goalId')),
    activityFactor: Number(checked('activityFactor')),
    diet: checked('diet') || 'none',
    allergies: [...form.querySelectorAll('input[name="allergies"]:checked')].map((c) => c.value),
    dislikes,
  };

  nextBtn.disabled = true;
  nextBtn.textContent = 'שומרים...';
  try {
    await api('/api/auth/register', { method: 'POST', body });
    window.location.href = '/dashboard';
  } catch (err) {
    // jump back to the step that holds the problematic field
    const stepOf = { name: 0, email: 0, password: 0, gender: 1, birthDate: 1, heightCm: 1, weightKg: 1, goalId: 2, activityFactor: 2 };
    if (err.field in stepOf) { show(stepOf[err.field]); markInvalid(err.field); }
    showError(err.message);
    nextBtn.disabled = false;
    nextBtn.textContent = current === steps.length - 1 ? 'לחישוב היעד שלי' : 'המשך';
  }
});

form.addEventListener('submit', (e) => e.preventDefault());
form.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.id !== 'dislikeInput' && e.target.tagName === 'INPUT') {
    e.preventDefault();
    nextBtn.click();
  }
});

show(0);
