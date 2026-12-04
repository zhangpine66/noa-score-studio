import { modules, allRules, blankDraft, normalizeDraft, calculate, resultText, parseProblemText } from './scoring.js';

const $ = id => document.getElementById(id);
const icons = { scene: 'car', safety: 'shield', efficiency: 'route' };
const icon = name => `<svg aria-hidden="true"><use href="#i-${name}"/></svg>`;
const escape = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const number = value => value === null ? '待补齐' : value.toFixed(2);
const signed = value => value === null ? '待确认' : `${value >= 0 ? '+' : '−'}${Math.abs(value).toFixed(2)}`;
const draftKey = 'noa-score-draft-v1';
const historyKey = 'noa-score-history-v1';
let storageAvailable = true;
function readStorage(key, fallback) {
  try { const raw = localStorage.getItem(key); return raw === null ? fallback : JSON.parse(raw); }
  catch { storageAvailable = false; return fallback; }
}
const storedDraft = readStorage(draftKey, null);
let draft = normalizeDraft(storedDraft?.draft);
let savedId = typeof storedDraft?.recordId === 'string' ? storedDraft.recordId : null;
const storedHistory = readStorage(historyKey, []);
let history = Array.isArray(storedHistory) ? storedHistory.filter(item => item && typeof item.id === 'string' && typeof item.date === 'string' && Number.isFinite(Date.parse(item.date))).map(item => ({ id: item.id, date: item.date, draft: normalizeDraft(item.draft) })) : [];
let activeModule = 'scene';
let page = 'calculator';
let timer;
let pendingAction = null;
const invalidFields = new Set();
let recognition = null;
let recognitionApplied = false;
let appliedText = '';
const textExample = '退出NOA两次，避让不及时接管一次，无效变道3次。\n全程接管3次，本车用时40分钟，全场最短用时36分钟。';

function toast(text) {
  clearTimeout(timer);
  $('toast').textContent = text;
  $('toast').hidden = false;
  timer = setTimeout(() => { $('toast').hidden = true; }, 3400);
}
function persistDraft() {
  try {
    localStorage.setItem(draftKey, JSON.stringify({ draft, recordId: savedId }));
    storageAvailable = true;
  } catch {
    storageAvailable = false;
  }
  $('draft-status').textContent = storageAvailable ? savedId ? '当前评分 · 记录编辑中' : '当前评分 · 草稿' : '本地存储不可用';
  $('save-record').innerHTML = `${icon('save')}${savedId ? '更新评分记录' : '保存评分记录'}`;
  document.querySelector('.save-note').textContent = storageAvailable ? '自动保存当前草稿 · 记录仅在本浏览器可用' : '浏览器存储不可用，请复制结果另行留存';
}
function getResult() {
  const result = calculate(draft);
  if (invalidFields.size) {
    result.messages.push('问题次数须为 0–9999 的整数；事故扣分合计须为非负数。请检查标红输入。');
    result.valid = false;
    result.total = null;
  }
  return result;
}
function renderTabs() {
  $('module-tabs').innerHTML = modules.map(module => `<button id="tab-${module.id}" role="tab" aria-controls="rule-list" aria-selected="${module.id === activeModule}" tabindex="${module.id === activeModule ? 0 : -1}" class="module-tab ${module.color} ${module.id === activeModule ? 'active' : ''}" data-module="${module.id}">${icon(icons[module.id])}${module.name}<small id="tab-score-${module.id}">${module.max}</small></button>`).join('');
}
function renderRules() {
  const module = modules.find(module => module.id === activeModule);
  $('rule-list').setAttribute('aria-labelledby', `tab-${module.id}`);
  let previousGroup;
  $('rule-list').innerHTML = `<div class="rule-list-heading"><span>${module.description}</span><span>扣分 / 次 &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; 发生次数</span></div>` + module.rules.map((rule, index) => {
    const group = module.id === 'safety' && rule.group !== previousGroup ? `<div class="rule-group-label">${rule.group}</div>` : '';
    previousGroup = rule.group;
    return `${group}<div class="rule-row ${draft.counts[rule.id] ? 'has-count' : ''}" data-row="${rule.id}"><span class="rule-number">${String(index + 1).padStart(2, '0')}</span><div class="rule-copy"><strong id="rule-label-${rule.id}">${rule.name}</strong><p id="rule-note-${rule.id}">${rule.note}</p></div><span class="penalty-label">−<b>${rule.penalty}</b> 分</span><div class="counter"><button data-count="${rule.id}" data-change="-1" aria-label="减少${rule.name}次数" ${draft.counts[rule.id] === 0 ? 'disabled' : ''}>−</button><input id="count-${rule.id}" data-rule="${rule.id}" type="number" inputmode="numeric" min="0" max="9999" step="1" value="${draft.counts[rule.id]}" aria-labelledby="rule-label-${rule.id}" aria-describedby="rule-note-${rule.id}"><button data-count="${rule.id}" data-change="1" aria-label="增加${rule.name}次数" ${draft.counts[rule.id] === 9999 ? 'disabled' : ''}>+</button></div></div>`;
  }).join('') + (module.id === 'safety' ? `<div class="accident-block"><h3>交通事故</h3><div class="accident-field"><label for="accidentDeduction">其他事故扣分合计（裁判定责）</label><input id="accidentDeduction" type="number" inputmode="decimal" min="0" max="99990" step="any" value="${draft.accidentDeduction}" aria-label="其他事故扣分合计">分</div><p>每次事故最多扣 10 分，多起事故填写合计。表格与单方事故附注有差异，请按裁判确认结果填写。</p><label class="disqualify-label"><input id="disqualified" type="checkbox" ${draft.disqualified ? 'checked' : ''}><span>NOA 状态下，发生危及第三方安全且全责的事故（直接淘汰）</span></label></div>` : '');
  document.querySelectorAll('[data-module]').forEach(button => {
    const active = button.dataset.module === activeModule;
    button.classList.toggle('active', active);
    button.setAttribute('aria-selected', active);
    button.tabIndex = active ? 0 : -1;
  });
}
function updateCounter(id) {
  const row = document.querySelector(`[data-row="${id}"]`);
  if (!row) return;
  row.classList.toggle('has-count', draft.counts[id] > 0);
  row.querySelector('[data-change="-1"]').disabled = draft.counts[id] === 0;
  row.querySelector('[data-change="1"]').disabled = draft.counts[id] === 9999;
}
function renderResult() {
  const result = getResult();
  const display = result.total ?? result.base;
  const parts = display.toFixed(2).split('.');
  $('score-number').textContent = result.disqualified ? '淘汰' : parts[0];
  $('score-decimal').textContent = result.disqualified ? '' : `.${parts[1]}`;
  $('score-unit').textContent = result.disqualified ? '' : result.total === null ? '/ 110' : '/ 120';
  $('result-badge').textContent = result.disqualified ? '终止计分' : !result.valid || result.needsReview ? '请核对' : result.total === null ? '待补齐' : '最终得分';
  $('score-caption').textContent = result.disqualified ? '危及第三方安全且全责 · 不计有效总分' : !result.valid ? '仅显示基础分 · 输入存在冲突' : result.needsReview ? '基础得分 · 尚有文字描述待确认' : result.total === null ? '基础得分 · 加分信息待补齐' : '最终总分 · 已包含加分与接管扣分';
  document.querySelector('.score-card').classList.toggle('disqualified', result.disqualified);
  $('score-modules').innerHTML = result.breakdown.map(module => `<div class="score-module"><div class="score-module-label"><span>${icon(icons[module.id])}${module.short}</span><strong>${Number(module.score.toFixed(2))} <small>/ ${module.max}</small></strong></div><div class="progress ${module.color}"><span style="width:${module.score / module.max * 100}%"></span></div></div>`).join('');
  result.breakdown.forEach(module => { $(`tab-score-${module.id}`).textContent = Number(module.score.toFixed(2)); });
  $('zero-bonus').textContent = !result.valid && draft.journey === 'clean' ? '请核对' : signed(result.zeroBonus);
  $('finish-score').textContent = result.finishScore === null ? '待补齐' : signed(result.finishScore);
  $('finish-explanation').textContent = result.timeBonus === null ? '用时加分 − 0.5 × 接管次数' : `用时加分 ${number(result.timeBonus)} − 接管扣分 ${number(result.takeoverDeduction)}`;
  $('deduction-total').textContent = `−${Number(result.actualDeduction.toFixed(2))} 分`;
  $('issue-count').textContent = `${result.issueTypes} 项问题`;
  $('deduction-detail').innerHTML = result.issueTypes === 0 ? `<div class="empty-detail">${icon('check')}<p><strong>尚未录入扣分问题</strong>点击 + 或直接填写发生次数，查看逐项明细。</p></div>` : result.breakdown.filter(module => module.deductions.length).map(module => `<div class="deduction-group"><h4>${module.name}</h4>${module.deductions.map(item => `<div class="deduction-item"><span>${item.name}${item.count === null ? '' : ` × ${item.count}`}</span><strong>−${Number(item.deduction.toFixed(2))}</strong></div>`).join('')}${module.rawDeduction > module.max ? `<p class="cap-note">原始扣分 ${Number(module.rawDeduction.toFixed(2))}，本模块封底 0 分</p>` : ''}</div>`).join('');
  $('validation-messages').innerHTML = result.disqualified ? '<div class="validation-note danger"><strong>本次评分结果：淘汰</strong>可保存记录，但不计有效总分。</div>' : result.messages.length ? `<div class="validation-note warning">${result.messages.map(escape).join('<br>')}</div>` : result.missing.length ? `<div class="validation-note"><strong>总分还差一步</strong>待补齐：${result.missing.map(escape).join('、')}。</div>` : '<div class="validation-note"><strong>计分信息已补齐</strong>当前显示最终总分，可保存或复制结果。</div>';
  renderTextReview();
}
function renderTextReview() {
  $('text-review').hidden = draft.reviewNotes.length === 0;
  $('text-review').innerHTML = draft.reviewNotes.length ? `<div class="text-review-box"><h3>${draft.reviewNotes.length} 条描述需要你确认</h3><ul>${draft.reviewNotes.map(note => `<li>${escape(note)}</li>`).join('')}</ul><p>可在问题计数中补充正确项，或修改原文后重新识别。复核前不显示最终总分。</p><button id="acknowledge-text" class="button secondary">已复核，忽略以上未识别内容</button></div>` : '';
}
function renderRecognition() {
  const container = $('text-recognition');
  container.hidden = recognition === null;
  if (!recognition) return;
  const labels = { vehicle: '车型', station: '站点', duration: '本车用时（分钟）', fastest: '全场最短用时（分钟）', takeovers: '接管总次数', journey: '全程状态', accidentDeduction: '事故扣分合计', disqualified: '裁判判定' };
  const metadata = Object.entries(recognition.fields).map(([key, value]) => `${labels[key]}：${key === 'journey' ? value === 'clean' ? '无断点无接管' : '有断点或接管' : key === 'disqualified' ? '淘汰' : value}`);
  const notes = [...recognition.assumptions, ...recognition.ignored];
  container.innerHTML = `<div class="recognition-block"><div class="recognition-title"><span>${recognitionApplied ? '识别结果已应用' : '识别结果 · 尚未应用'}</span><small>${recognition.entries.length} 条明确问题</small></div>${allRules.filter(rule => recognition.entries.some(entry => entry.id === rule.id)).map(rule => `<div class="recognition-row"><span>${rule.name} × ${recognition.counts[rule.id]}</span><strong>−${rule.penalty * recognition.counts[rule.id]} 分</strong></div>`).join('')}${metadata.length ? `<div class="recognition-metadata">${metadata.map(escape).join('<br>')}</div>` : ''}${notes.length ? `<details class="recognition-notes"><summary>查看默认次数与不计分说明（${notes.length}）</summary><ul>${notes.map(note => `<li>${escape(note)}</li>`).join('')}</ul></details>` : ''}${!recognitionApplied && recognition.unresolved.length ? `<div class="recognition-empty">${recognition.unresolved.map(escape).join('<br>')}</div>` : ''}${recognitionApplied ? '<p class="recognition-pending">当前得分见实时评分；仍可手动调整问题计数。</p>' : ''}</div>`;
}
function resetTextEntry() {
  $('problem-text').value = draft.problemText;
  recognition = draft.problemText ? parseProblemText(draft.problemText) : null;
  recognitionApplied = Boolean(draft.problemText);
  appliedText = draft.problemText;
  $('parse-problems').disabled = Boolean(appliedText);
  renderRecognition();
  renderTextReview();
}
function syncForm() {
  for (const id of ['vehicle', 'station', 'duration', 'fastest', 'takeovers', 'journey', 'notes']) $(id).value = draft[id];
  renderRules();
  renderResult();
  persistDraft();
  resetTextEntry();
}
function applyRecognition(parsed, source, mode) {
  const combine = mode === 'append' || !parsed.hasProblems;
  const counts = parsed.hasProblems ? Object.fromEntries(allRules.map(rule => [rule.id, parsed.counts[rule.id] + (mode === 'append' ? draft.counts[rule.id] : 0)])) : { ...draft.counts };
  if (Object.values(counts).some(count => count > 9999)) { toast('追加后问题次数超过 9999，请核对或使用替换模式'); return; }
  const problemText = combine && draft.problemText ? `${draft.problemText}\n${source}` : source;
  if (problemText.length > 6000) { toast('累计原文超过 6000 字，请新建评分或使用替换模式'); return; }
  draft = normalizeDraft({ ...draft, ...parsed.fields, counts, problemText, reviewNotes: [...new Set([...(combine ? draft.reviewNotes : []), ...parsed.unresolved])] });
  invalidFields.clear();
  for (const id of ['vehicle', 'station', 'duration', 'fastest', 'takeovers', 'journey', 'notes']) $(id).value = draft[id];
  recognition = parsed; recognitionApplied = true; appliedText = source;
  $('parse-problems').disabled = true;
  renderRules(); renderResult(); renderRecognition(); persistDraft();
  toast(parsed.unresolved.length ? '已计算明确问题，待确认描述请先复核' : '文字已识别并计分');
}
function switchModule(id, focus = false) {
  activeModule = id;
  invalidFields.forEach(field => { if (field.startsWith('count-') || field === 'accidentDeduction') invalidFields.delete(field); });
  renderRules();
  renderResult();
  if (focus) $(`tab-${id}`).focus();
}
function renderHistory() {
  $('history-count').textContent = history.length;
  $('history-list').innerHTML = history.length === 0 ? `<div class="card history-empty"><div class="empty-icon">${icon('history')}</div><h2>第一份评分，等你记录</h2><p>完成评分后点击“保存评分记录”，即可在这里重新打开。</p><button class="button primary" data-page="calculator">${icon('arrow')}开始计算</button></div>` : `<div class="history-grid">${history.map(record => {
    const result = calculate(record.draft);
    const label = result.disqualified ? '淘汰' : result.total === null ? '未完成' : '已完成';
    const date = new Intl.DateTimeFormat('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(record.date));
    return `<article class="card history-record"><div class="record-top"><h2>${escape(record.draft.vehicle || '未命名车型')}</h2><span class="record-status">${label}</span></div><p class="record-meta">${escape(record.draft.station || '未填写站点')} · ${date}</p><div class="record-score">${result.disqualified ? '淘汰' : number(result.total ?? result.base)}<small>${result.disqualified ? '无有效总分' : result.total === null ? '基础分 / 110' : '总分 / 120'}</small></div><div class="record-breakdown">${result.breakdown.map(module => `<span>${module.short.slice(0, 2)} ${Number(module.score.toFixed(2))}</span>`).join('')}</div><button class="button secondary record-open" data-record="${escape(record.id)}">重新打开 ${icon('arrow')}</button></article>`;
  }).join('')}</div>`;
}
function showPage(next) {
  page = ['calculator', 'history', 'rules'].includes(next) ? next : 'calculator';
  document.querySelectorAll('.page').forEach(section => { section.hidden = section.id !== `page-${page}`; });
  document.querySelectorAll('.nav-item').forEach(button => {
    const active = button.dataset.page === page;
    button.classList.toggle('active', active);
    if (active) button.setAttribute('aria-current', 'page'); else button.removeAttribute('aria-current');
  });
  $('page-crumb').textContent = { calculator: '评分计算', history: '评分记录', rules: '规则说明' }[page];
  if (page === 'history') renderHistory();
  if (location.hash !== `#${page}`) window.history.replaceState(null, '', `#${page}`);
  window.scrollTo({ top: 0, behavior: 'instant' });
}
function confirmAction(title, description, button, action) {
  $('dialog-title').textContent = title;
  $('dialog-description').textContent = description;
  $('dialog-confirm').textContent = button;
  pendingAction = action;
  $('confirm-dialog').showModal();
}
function hasData() {
  return Object.values(draft.counts).some(Boolean) || ['vehicle', 'station', 'duration', 'fastest', 'takeovers', 'notes', 'problemText'].some(id => draft[id] !== '') || draft.journey !== 'unknown' || draft.accidentDeduction > 0 || draft.disqualified || $('problem-text').value.trim() !== '';
}
function newScore() {
  const reset = () => {
    draft = blankDraft(); savedId = null; activeModule = 'scene'; invalidFields.clear();
    syncForm(); showPage('calculator'); toast('已新建评分');
  };
  if (hasData()) confirmAction('新建一份评分？', '当前草稿将被重置。请先保存需要保留的评分，已保存记录不受影响。', '确认新建', reset);
  else reset();
}

renderTabs();
syncForm();
renderHistory();
$('rules-reference').innerHTML = modules.map(module => `<section class="card reference-card"><div class="reference-heading">${icon(icons[module.id])}<h2>${module.name}</h2><span>${module.max} 分 · 最低 0 分</span></div>${module.rules.map(rule => `<div class="reference-row"><div><strong>${rule.name}</strong><p>${rule.note}</p></div><span>扣 ${rule.penalty} 分 / 次</span></div>`).join('')}</section>`).join('');
showPage(location.hash.slice(1));
window.addEventListener('hashchange', () => showPage(location.hash.slice(1)));

document.addEventListener('click', event => {
  const navigation = event.target.closest('[data-page]');
  if (navigation) showPage(navigation.dataset.page);
  if (event.target.closest('#acknowledge-text')) {
    draft.reviewNotes = [];
    renderResult(); renderRecognition(); persistDraft();
    toast('已按你的确认忽略待确认描述，请确保相关问题已手动补齐');
  }
  const tab = event.target.closest('[data-module]');
  if (tab) switchModule(tab.dataset.module);
  const change = event.target.closest('[data-count]');
  if (change) {
    const id = change.dataset.count;
    draft.counts[id] = Math.min(9999, Math.max(0, draft.counts[id] + Number(change.dataset.change)));
    const input = $(`count-${id}`);
    input.value = draft.counts[id]; input.setCustomValidity(''); input.removeAttribute('aria-invalid'); invalidFields.delete(input.id);
    updateCounter(id); renderResult(); persistDraft();
  }
  const open = event.target.closest('[data-record]');
  if (open) {
    const record = history.find(record => record.id === open.dataset.record);
    if (!record) return;
    const load = () => { draft = normalizeDraft(record.draft); savedId = record.id; invalidFields.clear(); activeModule = 'scene'; syncForm(); showPage('calculator'); toast('已打开评分记录，修改后可再次保存'); };
    if (hasData() && JSON.stringify(draft) !== JSON.stringify(record.draft)) confirmAction('打开这份评分记录？', '将替换当前草稿。请先保存需要保留的内容，历史记录不受影响。', '打开记录', load);
    else load();
  }
});
$('module-tabs').addEventListener('keydown', event => {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
  event.preventDefault();
  const index = modules.findIndex(module => module.id === activeModule);
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? modules.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : -1) + modules.length) % modules.length;
  switchModule(modules[next].id, true);
});
$('rule-list').addEventListener('input', event => {
  const input = event.target;
  if (input.dataset.rule) {
    const value = input.value === '' ? 0 : Number(input.value);
    const valid = !input.validity.badInput && Number.isSafeInteger(value) && value >= 0 && value <= 9999;
    input.setCustomValidity(valid ? '' : '请输入 0–9999 的整数');
    if (valid) { draft.counts[input.dataset.rule] = value; invalidFields.delete(input.id); input.removeAttribute('aria-invalid'); updateCounter(input.dataset.rule); }
    else { invalidFields.add(input.id); input.setAttribute('aria-invalid', 'true'); }
  } else if (input.id === 'accidentDeduction') {
    const value = input.value === '' ? 0 : Number(input.value);
    const valid = !input.validity.badInput && Number.isFinite(value) && value >= 0 && value <= 99990;
    input.setCustomValidity(valid ? '' : '请输入非负事故扣分合计');
    if (valid) { draft.accidentDeduction = value; invalidFields.delete(input.id); input.removeAttribute('aria-invalid'); }
    else { invalidFields.add(input.id); input.setAttribute('aria-invalid', 'true'); }
  } else if (input.id === 'disqualified') draft.disqualified = input.checked;
  else return;
  renderResult(); persistDraft();
});
$('rule-list').addEventListener('focusout', event => { if (event.target.dataset.rule && event.target.value === '') event.target.value = 0; });
for (const id of ['vehicle', 'station', 'duration', 'fastest', 'takeovers', 'journey', 'notes']) {
  $(id).addEventListener('input', event => { draft[id] = event.target.value; renderResult(); persistDraft(); });
}
$('new-score').addEventListener('click', newScore);
$('history-new').addEventListener('click', newScore);
$('clear-counts').addEventListener('click', () => {
  if (!Object.values(draft.counts).some(Boolean) && !draft.accidentDeduction && !draft.disqualified && !invalidFields.size) return;
  confirmAction('清空所有问题计数？', '将清空三个模块的问题次数和事故信息，车辆信息、用时与接管总次数保持不变。', '清空计数', () => { draft.counts = blankDraft().counts; draft.accidentDeduction = 0; draft.disqualified = false; invalidFields.clear(); renderRules(); renderResult(); persistDraft(); toast('已清空三个模块的问题计数'); });
});
$('dialog-cancel').addEventListener('click', () => { pendingAction = null; $('confirm-dialog').close(); });
$('dialog-confirm').addEventListener('click', () => { const action = pendingAction; pendingAction = null; $('confirm-dialog').close(); action?.(); });
$('confirm-dialog').addEventListener('cancel', () => { pendingAction = null; });
$('save-record').addEventListener('click', () => {
  const result = getResult();
  if (!result.valid) { toast('请先修正输入冲突，再保存评分'); return; }
  const record = { id: savedId || crypto.randomUUID(), date: new Date().toISOString(), draft: normalizeDraft(draft) };
  const previous = history.findIndex(item => item.id === record.id);
  const updated = previous < 0 ? [record, ...history] : history.map(item => item.id === record.id ? record : item);
  try { localStorage.setItem(historyKey, JSON.stringify(updated)); }
  catch { storageAvailable = false; toast('未能保存：浏览器存储不可用或已满，请复制结果'); return; }
  history = updated; savedId = record.id; persistDraft(); renderHistory();
  toast(result.disqualified ? '已保存淘汰记录' : result.total === null ? '已保存未完成记录，可稍后补齐' : previous < 0 ? '评分记录已保存' : '评分记录已更新');
});
$('copy-result').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(resultText(draft, getResult())); toast('评分明细已复制'); }
  catch { toast('浏览器未允许复制，请检查剪贴板权限'); }
});
$('problem-text').addEventListener('input', () => {
  recognition = null; recognitionApplied = false; renderRecognition();
  $('parse-problems').disabled = $('problem-text').value.trim() === appliedText;
});
$('text-mode').addEventListener('change', () => {
  document.querySelector('.text-mode-note').textContent = $('text-mode').value === 'append' ? '追加模式只增加识别出的次数；全程接管总数和用时仅按文字中的明确值更新，不与原值相加。' : '替换模式清空原问题次数后填入识别结果；未在文字中提供的用时、车辆信息和事故定责保持不变。';
});
$('text-example').addEventListener('click', () => {
  $('problem-text').value = textExample;
  $('problem-text').dispatchEvent(new Event('input', { bubbles: true }));
  $('problem-text').focus();
});
$('parse-problems').addEventListener('click', () => {
  const source = $('problem-text').value.trim();
  if (!source) { toast('请先输入问题描述'); return; }
  const parsed = parseProblemText(source);
  recognition = parsed; recognitionApplied = false; renderRecognition();
  if (!parsed.hasChanges) { toast('没有可直接计分的明确项，请查看提示并补充描述'); return; }
  const mode = $('text-mode').value;
  const apply = () => applyRecognition(parsed, source, mode);
  if (parsed.hasProblems && mode === 'replace' && (Object.values(draft.counts).some(Boolean) || draft.reviewNotes.length > 0)) confirmAction('替换当前问题次数？', '将用这段文字的识别结果替换三个模块的全部问题次数。未在文字中提供的用时、车辆与事故定责信息不变，历史记录不受影响。', '替换并计算', apply);
  else apply();
});
