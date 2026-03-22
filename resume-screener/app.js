/* ╔══════════════════════════════════════════════╗
   ║  ResumeAI Screener – Core Logic (app.js)    ║
   ╚══════════════════════════════════════════════╝ */

'use strict';

/* ──────────────────────────────────────────
   0. GLOBALS
────────────────────────────────────────── */
let candidateCount = 0;
let lastResults    = [];

// PDF.js worker
if (typeof pdfjsLib !== 'undefined') {
  pdfjsLib.GlobalWorkerOptions.workerSrc =
    'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
}

/* ──────────────────────────────────────────
   1. CANDIDATE MANAGEMENT UI
────────────────────────────────────────── */
function addCandidate(name = '', text = '') {
  candidateCount++;
  const id  = candidateCount;
  const con = document.getElementById('candidates-container');

  const entry = document.createElement('div');
  entry.className = 'candidate-entry';
  entry.id = `candidate-${id}`;
  entry.innerHTML = `
    <div class="candidate-top">
      <div class="candidate-num">${id}</div>
      <input type="text" class="text-input candidate-name-inp"
             placeholder="Candidate name (e.g. Jane Doe)"
             value="${escHtml(name)}" />
      <button class="remove-btn" onclick="removeCandidate(${id})" title="Remove candidate">✕</button>
    </div>
    <textarea class="textarea resume-textarea" id="resume-text-${id}"
      placeholder="Paste resume text here…

Education, skills, experience, achievements, projects — everything helps.">${escHtml(text)}</textarea>
    <div class="upload-area" id="drop-${id}"
         onclick="document.getElementById('file-inp-${id}').click()"
         ondragover="handleDragOver(event, ${id})"
         ondragleave="handleDragLeave(event, ${id})"
         ondrop="handleDrop(event, ${id})">
      📎 Click to upload or drag &amp; drop a <strong>.txt</strong> / <strong>.pdf</strong> resume file
      <input type="file" id="file-inp-${id}" accept=".txt,.pdf" onchange="handleFileUpload(event, ${id})" />
    </div>
  `;
  con.appendChild(entry);
  renumberCandidates();
}

function removeCandidate(id) {
  const el = document.getElementById(`candidate-${id}`);
  if (el) {
    el.style.animation = 'none';
    el.style.transition = '0.25s ease';
    el.style.opacity = '0';
    el.style.transform = 'translateY(-8px)';
    setTimeout(() => { el.remove(); renumberCandidates(); }, 250);
  }
}

function renumberCandidates() {
  document.querySelectorAll('.candidate-entry').forEach((el, i) => {
    const numEl = el.querySelector('.candidate-num');
    if (numEl) numEl.textContent = i + 1;
  });
}

/* ──────────────────────────────────────────
   2. FILE UPLOAD / DRAG-DROP
────────────────────────────────────────── */
async function handleFileUpload(event, id) {
  const file = event.target.files[0];
  if (!file) return;
  const text = await extractText(file);
  const inp  = document.getElementById(`resume-text-${id}`);
  if (inp) inp.value = text;
  // Auto-fill name from filename
  const nameInp = document.querySelector(`#candidate-${id} .candidate-name-inp`);
  if (nameInp && !nameInp.value.trim()) {
    nameInp.value = file.name.replace(/\.[^.]+$/, '').replace(/[-_]/g, ' ');
  }
  showToast(`✅ Loaded: ${file.name}`);
}

function handleDragOver(event, id) {
  event.preventDefault();
  document.getElementById(`drop-${id}`)?.classList.add('drag-over');
}
function handleDragLeave(event, id) {
  document.getElementById(`drop-${id}`)?.classList.remove('drag-over');
}
async function handleDrop(event, id) {
  event.preventDefault();
  document.getElementById(`drop-${id}`)?.classList.remove('drag-over');
  const file = event.dataTransfer.files[0];
  if (!file) return;
  const text = await extractText(file);
  const inp  = document.getElementById(`resume-text-${id}`);
  if (inp) inp.value = text;
  const nameInp = document.querySelector(`#candidate-${id} .candidate-name-inp`);
  if (nameInp && !nameInp.value.trim()) {
    nameInp.value = file.name.replace(/\.[^.]+$/, '').replace(/[-_]/g, ' ');
  }
  showToast(`✅ Dropped: ${file.name}`);
}

async function handleBulkUpload(event) {
  const files = Array.from(event.target.files);
  if (!files.length) return;
  for (const file of files) {
    const text = await extractText(file);
    const name = file.name.replace(/\.[^.]+$/, '').replace(/[-_]/g, ' ');
    addCandidate(name, text);
  }
  showToast(`📁 Added ${files.length} resume(s)`);
}

/* ── Text extractor  ── */
async function extractText(file) {
  if (file.type === 'application/pdf' || file.name.endsWith('.pdf')) {
    return extractPDF(file);
  }
  return new Promise((res, rej) => {
    const reader = new FileReader();
    reader.onload = e => res(e.target.result);
    reader.onerror = rej;
    reader.readAsText(file);
  });
}

async function extractPDF(file) {
  if (typeof pdfjsLib === 'undefined') {
    showToast('⚠️ PDF.js not loaded. Paste resume text manually.');
    return '';
  }
  const arrayBuffer = await file.arrayBuffer();
  const pdf  = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  let   text = '';
  for (let i = 1; i <= pdf.numPages; i++) {
    const page    = await pdf.getPage(i);
    const content = await page.getTextContent();
    text += content.items.map(s => s.str).join(' ') + '\n';
  }
  return text.trim();
}

/* ──────────────────────────────────────────
   3. NLP UTILITIES
────────────────────────────────────────── */
const STOPWORDS = new Set([
  'a','an','the','and','or','but','in','on','at','to','for','of','with',
  'by','from','is','are','was','were','be','been','being','have','has',
  'had','do','does','did','not','no','nor','so','yet','both','either',
  'as','if','then','than','that','this','these','those','it','its','we',
  'i','you','he','she','they','us','our','your','their','my','his','her',
  'will','would','can','could','should','may','might','must','shall',
  'also','just','very','about','into','out','up','down','over','under'
]);

function tokenize(text) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9#+.\-\s]/g, ' ')
    .split(/\s+/)
    .filter(t => t.length > 2 && !STOPWORDS.has(t));
}

function termFreq(tokens) {
  const tf = {};
  tokens.forEach(t => { tf[t] = (tf[t] || 0) + 1; });
  const total = tokens.length || 1;
  Object.keys(tf).forEach(k => tf[k] /= total);
  return tf;
}

function cosSimilarity(vecA, vecB) {
  const allKeys = new Set([...Object.keys(vecA), ...Object.keys(vecB)]);
  let dot = 0, magA = 0, magB = 0;
  allKeys.forEach(k => {
    const a = vecA[k] || 0;
    const b = vecB[k] || 0;
    dot  += a * b;
    magA += a * a;
    magB += b * b;
  });
  if (!magA || !magB) return 0;
  return dot / (Math.sqrt(magA) * Math.sqrt(magB));
}

/* ──────────────────────────────────────────
   4. SKILLS DICTIONARY
────────────────────────────────────────── */
const SKILL_GROUPS = {
  'languages': ['python','java','javascript','typescript','c++','c#','go','rust','ruby','php','swift','kotlin','scala','r','matlab','bash','sql','html','css'],
  'frameworks': ['react','angular','vue','svelte','nextjs','nuxtjs','express','fastapi','django','flask','spring','rails','laravel','flutter','tensorflow','pytorch','keras','sklearn','scikit'],
  'cloud': ['aws','gcp','azure','heroku','vercel','netlify','digitalocean','firebase','supabase'],
  'devops': ['docker','kubernetes','jenkins','github','gitlab','ci/cd','cicd','terraform','ansible','helm','nginx','linux'],
  'databases': ['mysql','postgresql','mongodb','redis','elasticsearch','cassandra','dynamodb','sqlite','oracle','neo4j','firestore'],
  'methodology': ['agile','scrum','kanban','tdd','bdd','rest','graphql','microservices','mvc','solid','oop','ddd'],
  'analytics': ['tableau','powerbi','looker','bigquery','spark','hadoop','airflow','dbt','etl','pandas','numpy','matplotlib'],
  'ai_ml': ['machine learning','deep learning','nlp','computer vision','llm','rag','gpt','bert','transformer','reinforcement','recommendation','neural','embedding','vector'],
  'design': ['figma','sketch','xd','photoshop','illustrator','ui/ux','ux','wireframe','prototype'],
  'soft': ['leadership','communication','teamwork','problem solving','analytical','detail','initiative','collaboration','mentoring','presentation']
};

// Flatten all skills into a quick-lookup map
const SKILL_MAP = {};
Object.entries(SKILL_GROUPS).forEach(([cat, skills]) => {
  skills.forEach(s => { SKILL_MAP[s] = cat; });
});

function extractSkills(text) {
  const lower = text.toLowerCase();
  const found = new Set();
  Object.keys(SKILL_MAP).forEach(skill => {
    if (lower.includes(skill)) found.add(skill);
  });
  return found;
}

/* ──────────────────────────────────────────
   5. EXPERIENCE EXTRACTOR
────────────────────────────────────────── */
function extractExperienceYears(text) {
  const matches = text.match(/(\d+)\+?\s*(?:years?|yrs?)\s*(?:of)?\s*(?:experience|exp)/gi) || [];
  if (matches.length) {
    const nums = matches.map(m => parseInt(m));
    return Math.max(...nums);
  }
  // Fallback: count work entries heuristically
  const workLines = (text.match(/\b(20\d{2}|19\d{2})\b/g) || []).length;
  return Math.min(Math.floor(workLines / 2), 15);
}

function extractJDExperienceRequired(jd) {
  const m = jd.match(/(\d+)\+?\s*(?:years?|yrs?)/i);
  return m ? parseInt(m[1]) : 0;
}

/* ──────────────────────────────────────────
   6. EDUCATION EXTRACTOR
────────────────────────────────────────── */
const DEGREE_RANKS = {
  'phd': 5, 'doctorate': 5,
  'mba': 4, 'master': 4, 'mtech': 4, 'ms ': 4,
  'bachelor': 3, 'btech': 3, 'bsc': 3, 'be ': 3, 'b.tech': 3, 'b.e': 3, 'b.sc': 3,
  'diploma': 2, 'associate': 2,
  'high school': 1, 'hsc': 1, 'ssc': 1
};

function extractDegreeRank(text) {
  const lower = text.toLowerCase();
  let rank = 0;
  Object.entries(DEGREE_RANKS).forEach(([deg, r]) => {
    if (lower.includes(deg) && r > rank) rank = r;
  });
  return rank;
}

/* ──────────────────────────────────────────
   7. SCORING ENGINE
────────────────────────────────────────── */
function scoreCandidate(jdText, resumeText) {
  const jdTokens  = tokenize(jdText);
  const resTokens = tokenize(resumeText);

  // ── 7a. TF-IDF cosine (40 pts)
  const jdVec  = termFreq(jdTokens);
  const resVec = termFreq(resTokens);
  const cos    = cosSimilarity(jdVec, resVec);
  const simScore = Math.round(cos * 40 * 5); // scale 0-40, boosted

  // ── 7b. Skills match (30 pts)
  const jdSkills  = extractSkills(jdText);
  const resSkills = extractSkills(resumeText);
  const matched   = [...jdSkills].filter(s => resSkills.has(s));
  const missing   = [...jdSkills].filter(s => !resSkills.has(s));
  const extraSkills = [...resSkills].filter(s => !jdSkills.has(s));
  const skillRatio  = jdSkills.size > 0 ? matched.length / jdSkills.size : 0;
  const skillScore  = Math.round(skillRatio * 30);

  // ── 7c. Experience (15 pts)
  const jdExp     = extractJDExperienceRequired(jdText);
  const resExp    = extractExperienceYears(resumeText);
  let   expScore  = 0;
  if (jdExp === 0) {
    expScore = Math.min(15, resExp > 0 ? 10 + Math.min(resExp, 5) : 8);
  } else {
    const ratio = Math.min(resExp / jdExp, 1.5);
    expScore = Math.round(Math.min(ratio, 1) * 15);
  }

  // ── 7d. Education (15 pts)
  const jdEduRank  = extractDegreeRank(jdText);
  const resEduRank = extractDegreeRank(resumeText);
  let   eduScore   = 0;
  if (jdEduRank === 0) {
    eduScore = resEduRank >= 3 ? 15 : resEduRank >= 2 ? 10 : 7;
  } else {
    eduScore = resEduRank >= jdEduRank ? 15 : Math.round((resEduRank / jdEduRank) * 15);
  }

  // ── 7e. Keyword bonus (prevents 0 from cosine when skills match)
  const jdWords  = new Set(jdTokens.filter(t => t.length > 4));
  const resWords = new Set(resTokens);
  const kwMatch  = [...jdWords].filter(w => resWords.has(w));
  const kwBonus  = Math.min(kwMatch.length * 0.3, 8);

  // ── Total
  const total = Math.min(100, Math.max(0,
    simScore + skillScore + expScore + eduScore + kwBonus
  ));

  return {
    total: Math.round(total),
    breakdown: {
      similarity:  Math.min(40, simScore),
      skills:      skillScore,
      experience:  expScore,
      education:   eduScore
    },
    jdSkills,
    resSkills,
    matched,
    missing,
    extraSkills,
    jdExp,
    resExp,
    jdEduRank,
    resEduRank
  };
}

/* ──────────────────────────────────────────
   8. INSIGHTS GENERATOR
────────────────────────────────────────── */
function generateInsights(scoreData, jdText, resumeText, name) {
  const { matched, missing, extraSkills, total, resExp, jdExp, resEduRank, jdEduRank } = scoreData;

  /* Strengths */
  const strengths = [];

  if (matched.length > 0) {
    const s = matched.slice(0, 3).map(capitalize).join(', ');
    strengths.push(`Strong skill alignment: ${s}`);
  }
  if (resExp > 0 && (jdExp === 0 || resExp >= jdExp)) {
    const label = jdExp === 0 ? `${resExp} years of experience detected` : `Meets experience requirement (${resExp}/${jdExp} yrs)`;
    strengths.push(label);
  }
  if (resEduRank >= 3 && resEduRank >= (jdEduRank || 0)) {
    const labels = ['', 'High school', 'Diploma', "Bachelor's", "Master's", 'PhD'];
    strengths.push(`Relevant educational background: ${labels[resEduRank] || 'Degree'}`);
  }
  if (extraSkills.length > 2) {
    strengths.push(`Additional skills beyond JD: ${extraSkills.slice(0,3).map(capitalize).join(', ')}`);
  }
  if (total >= 70) strengths.push('Comprehensive profile matching most JD requirements');
  // ensure at least 1
  if (strengths.length === 0) strengths.push('Resume submitted — manual review recommended');

  /* Gaps */
  const gaps = [];
  if (missing.length > 0) {
    const g = missing.slice(0, 3).map(capitalize).join(', ');
    gaps.push(`Missing key skills from JD: ${g}`);
  }
  if (jdExp > 0 && resExp < jdExp) {
    gaps.push(`Experience gap: ${resExp} of ${jdExp} required years`);
  }
  if (jdEduRank > 0 && resEduRank < jdEduRank) {
    const labels = ['', 'High school', 'Diploma', "Bachelor's", "Master's", 'PhD'];
    gaps.push(`Education below requirement (needs ${labels[jdEduRank] || 'higher degree'})`);
  }
  if (gaps.length === 0 && total < 70) {
    gaps.push('Limited keyword overlap with JD — resume may need more detail');
  }
  if (gaps.length === 0 && total < 90) {
    gaps.push('Some minor skill gaps remain compared to full JD');
  }
  if (gaps.length === 0) gaps.push('No significant gaps detected');

  return {
    strengths: strengths.slice(0, 3),
    gaps:      gaps.slice(0, 3)
  };
}

/* ──────────────────────────────────────────
   9. RECOMMENDATION
────────────────────────────────────────── */
function getRecommendation(score) {
  if (score >= 70) return { label: 'Strong Fit',    cls: 'strong',   emoji: '🟢' };
  if (score >= 40) return { label: 'Moderate Fit',  cls: 'moderate', emoji: '🟡' };
  return               { label: 'Not Fit',         cls: 'not-fit',  emoji: '🔴' };
}

/* ──────────────────────────────────────────
   10. MAIN SCREEN FUNCTION
────────────────────────────────────────── */
function screenCandidates() {
  const jdText = document.getElementById('jd-input').value.trim();
  if (!jdText) { showToast('⚠️ Please enter a Job Description first'); return; }

  const entries = document.querySelectorAll('.candidate-entry');
  if (!entries.length) { showToast('⚠️ Add at least one candidate'); return; }

  const candidates = [];
  let   valid      = 0;

  entries.forEach((entry, idx) => {
    const id         = entry.id.replace('candidate-', '');
    const nameInp    = entry.querySelector('.candidate-name-inp');
    const textArea   = entry.querySelector('.resume-textarea');
    const name       = (nameInp?.value.trim()) || `Candidate ${idx + 1}`;
    const resumeText = textArea?.value.trim() || '';
    if (!resumeText) return;
    valid++;

    const scoreData = scoreCandidate(jdText, resumeText);
    const insights  = generateInsights(scoreData, jdText, resumeText, name);
    const rec       = getRecommendation(scoreData.total);

    candidates.push({ name, resumeText, scoreData, insights, rec, idx: idx + 1 });
  });

  if (!valid) { showToast('⚠️ Please add resume text for at least one candidate'); return; }

  // Sort by score descending
  candidates.sort((a, b) => b.scoreData.total - a.scoreData.total);
  // Assign ranks
  candidates.forEach((c, i) => c.rank = i + 1);

  lastResults = candidates;
  renderResults(candidates, jdText);
}

/* ──────────────────────────────────────────
   11. RENDER RESULTS
────────────────────────────────────────── */
function renderResults(candidates, jdText) {
  document.getElementById('input-panel').classList.add('hidden');
  const panel = document.getElementById('results-panel');
  panel.classList.remove('hidden');

  // Subtitle
  document.getElementById('results-subtitle').textContent =
    `${candidates.length} candidate${candidates.length > 1 ? 's' : ''} screened · sorted by match score`;

  // Summary bar
  const strong   = candidates.filter(c => c.rec.cls === 'strong').length;
  const moderate = candidates.filter(c => c.rec.cls === 'moderate').length;
  const notFit   = candidates.filter(c => c.rec.cls === 'not-fit').length;
  document.querySelector('#sum-strong  .sum-count').textContent = strong;
  document.querySelector('#sum-moderate .sum-count').textContent = moderate;
  document.querySelector('#sum-not      .sum-count').textContent = notFit;
  document.getElementById('sum-total').textContent = candidates.length;

  // Cards
  const grid = document.getElementById('results-container');
  grid.innerHTML = '';

  candidates.forEach((c, i) => {
    const card = buildCard(c, i);
    grid.appendChild(card);
    // Animate score ring after paint
    setTimeout(() => animateRing(c), 100 + i * 80);
  });

  panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function buildCard(c, idx) {
  const { name, scoreData, insights, rec, rank } = c;
  const score = scoreData.total;

  const ribbonClass = rank === 1 ? 'gold' : rank === 2 ? 'silver' : rank === 3 ? 'bronze' : '';
  const ringColor   = rec.cls === 'strong' ? 'hsl(145,70%,50%)' :
                      rec.cls === 'moderate' ? 'hsl(40,90%,56%)' : 'hsl(355,75%,58%)';

  const circumference = 188.5; // 2π × 30

  const div = document.createElement('div');
  div.className = 'result-card';
  div.id = `rc-${rank}`;
  div.onclick = () => openModal(c);

  div.innerHTML = `
    <div class="rank-ribbon ${ribbonClass}">Rank #${rank}</div>

    <div class="card-top-row">
      <div class="score-ring-wrap" id="ring-wrap-${rank}">
        <svg viewBox="0 0 72 72">
          <circle class="score-track"    cx="36" cy="36" r="30"></circle>
          <circle class="score-progress" cx="36" cy="36" r="30"
                  id="ring-${rank}"
                  stroke="${ringColor}"
                  style="stroke-dasharray:${circumference}; stroke-dashoffset:${circumference}">
          </circle>
        </svg>
        <div class="score-text-wrap">
          <span class="score-number" id="snum-${rank}">0</span>
          <span class="score-pts">/ 100</span>
        </div>
      </div>
      <div class="candidate-info">
        <div class="candidate-name">${escHtml(name)}</div>
        <span class="fit-badge ${rec.cls}">${rec.emoji} ${rec.label}</span>
      </div>
    </div>

    <div class="insights-row">
      <div class="insight-box">
        <div class="insight-header strength">✅ Strengths</div>
        <ul class="insight-list">
          ${insights.strengths.map(s => `<li><span>•</span>${escHtml(s)}</li>`).join('')}
        </ul>
      </div>
      <div class="insight-box">
        <div class="insight-header gap">⚠️ Gaps</div>
        <ul class="insight-list">
          ${insights.gaps.map(g => `<li><span>•</span>${escHtml(g)}</li>`).join('')}
        </ul>
      </div>
    </div>

    <div class="score-breakdown">
      <div class="score-pill">Similarity <span>${scoreData.breakdown.similarity}</span></div>
      <div class="score-pill">Skills <span>${scoreData.breakdown.skills}</span></div>
      <div class="score-pill">Experience <span>${scoreData.breakdown.experience}</span></div>
      <div class="score-pill">Education <span>${scoreData.breakdown.education}</span></div>
    </div>

    <button class="view-details-btn" onclick="event.stopPropagation(); openModal(lastResults.find(r=>r.rank===${rank}))">
      View Detailed Analysis →
    </button>
  `;
  return div;
}

/* ──────────────────────────────────────────
   12. SCORE RING ANIMATION
────────────────────────────────────────── */
function animateRing(c) {
  const score  = c.scoreData.total;
  const rank   = c.rank;
  const circ   = 188.5;
  const offset = circ - (score / 100) * circ;

  const ring = document.getElementById(`ring-${rank}`);
  const numEl = document.getElementById(`snum-${rank}`);
  if (!ring || !numEl) return;

  ring.style.strokeDashoffset = offset;

  // Count-up animation
  let current = 0;
  const step  = score / 40;
  const timer = setInterval(() => {
    current = Math.min(current + step, score);
    numEl.textContent = Math.round(current);
    if (current >= score) clearInterval(timer);
  }, 25);
}

/* ──────────────────────────────────────────
   13. DETAIL MODAL
────────────────────────────────────────── */
function openModal(c) {
  if (!c) return;
  const modal = document.getElementById('detail-modal');
  const con   = document.getElementById('modal-content');
  const { name, scoreData, insights, rec } = c;
  const score = scoreData.total;

  const ringColor = rec.cls === 'strong' ? '#48c878' : rec.cls === 'moderate' ? '#ffb932' : '#eb5858';
  const circ = 188.5;
  const offset = circ - (score / 100) * circ;

  const subBars = [
    { label: 'Keyword Similarity',   value: scoreData.breakdown.similarity, max: 40, color: 'hsl(258,80%,65%)' },
    { label: 'Skills Match',         value: scoreData.breakdown.skills,     max: 30, color: 'hsl(210,100%,60%)' },
    { label: 'Experience Score',     value: scoreData.breakdown.experience, max: 15, color: 'hsl(175,80%,50%)' },
    { label: 'Education Score',      value: scoreData.breakdown.education,  max: 15, color: 'hsl(40,90%,56%)' }
  ];

  con.innerHTML = `
    <div class="modal-name">${escHtml(name)}</div>
    <div class="modal-role">Resume Analysis Report</div>

    <div class="modal-score-row">
      <div class="modal-big-score" style="color:${ringColor}">${score}</div>
      <div>
        <div style="font-size:0.8rem;color:var(--text-muted);margin-bottom:4px;">Match Score</div>
        <span class="fit-badge ${rec.cls}">${rec.emoji} ${rec.label}</span>
      </div>
    </div>

    <div class="modal-section-title">📊 Score Breakdown</div>
    ${subBars.map(b => `
      <div class="sub-bar">
        <div class="sub-bar-label">
          <span>${b.label}</span>
          <span style="font-weight:600;color:var(--text-primary)">${b.value} / ${b.max}</span>
        </div>
        <div class="sub-bar-track">
          <div class="sub-bar-fill"
               id="subbar-${b.label.replace(/\s/g,'')}"
               style="background:${b.color}; width:0">
          </div>
        </div>
      </div>
    `).join('')}

    <div class="modal-section-title">🎯 Key Strengths</div>
    <div class="modal-insights-grid">
      <div class="insight-box" style="grid-column:1/-1">
        <ul class="insight-list">
          ${insights.strengths.map(s => `<li style="margin-bottom:8px"><span>✅</span>${escHtml(s)}</li>`).join('')}
        </ul>
      </div>
    </div>

    <div class="modal-section-title">⚠️ Key Gaps</div>
    <div class="modal-insights-grid">
      <div class="insight-box" style="grid-column:1/-1">
        <ul class="insight-list">
          ${insights.gaps.map(g => `<li style="margin-bottom:8px"><span>•</span>${escHtml(g)}</li>`).join('')}
        </ul>
      </div>
    </div>

    ${scoreData.matched.length ? `
    <div class="modal-section-title">💡 Matched Skills</div>
    <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:4px">
      ${scoreData.matched.map(s => `<span class="score-pill" style="color:var(--strong-color);border-color:rgba(72,200,120,0.3)">${escHtml(capitalize(s))}</span>`).join('')}
    </div>` : ''}

    ${scoreData.missing.length ? `
    <div class="modal-section-title">❌ Missing JD Skills</div>
    <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:4px">
      ${scoreData.missing.map(s => `<span class="score-pill" style="color:var(--not-fit-color);border-color:rgba(235,88,88,0.3)">${escHtml(capitalize(s))}</span>`).join('')}
    </div>` : ''}

    <div class="modal-section-title">📄 Resume Preview</div>
    <div class="modal-resume-text">${escHtml(c.resumeText)}</div>
  `;

  modal.classList.remove('hidden');

  // Animate sub-bars
  setTimeout(() => {
    subBars.forEach(b => {
      const el = document.getElementById(`subbar-${b.label.replace(/\s/g,'')}`);
      if (el) el.style.width = `${(b.value / b.max) * 100}%`;
    });
  }, 80);
}

function closeModal(event) {
  if (event.target === document.getElementById('detail-modal')) {
    document.getElementById('detail-modal').classList.add('hidden');
  }
}
function closeModalDirect() {
  document.getElementById('detail-modal').classList.add('hidden');
}

/* ──────────────────────────────────────────
   14. RESET
────────────────────────────────────────── */
function resetApp() {
  document.getElementById('results-panel').classList.add('hidden');
  document.getElementById('results-container').innerHTML = '';
  document.getElementById('input-panel').classList.remove('hidden');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* ──────────────────────────────────────────
   15. UTILITIES
────────────────────────────────────────── */
function capitalize(str) {
  return str.charAt(0).toUpperCase() + str.slice(1);
}
function escHtml(str) {
  return String(str)
    .replace(/&/g,'&amp;')
    .replace(/</g,'&lt;')
    .replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;');
}

let toastTimer;
function showToast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add('hidden'), 3000);
}
