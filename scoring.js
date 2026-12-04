export const modules = [
  { id: 'scene', name: 'NOA 场景', short: '场景能力', max: 30, color: 'purple', description: '全场景能力与行泊衔接', rules: [
    { id: 'unavailable', name: '无法开启／人为不开 NOA', group: '全场景能力', penalty: 10, note: '每个不同名称路段计 1 次，同名路段不要重复填写。' },
    { id: 'exit', name: '退出 NOA', group: '全场景能力', penalty: 5, note: '包括降级到 LCC / ACC。' },
    { id: 'parking', name: '泊入／泊出失败或人工完成', group: '全场景能力', penalty: 5, note: '允许点选；无法泊出、无法泊入或人工泊入／泊出按裁判记录计次。' },
    { id: 'parkingBreak', name: '行泊断点', group: '全场景能力', penalty: 2, note: '以踩刹车接管为判定标准。' }
  ] },
  { id: 'safety', name: 'NOA 安全', short: '安全表现', max: 50, color: 'green', description: '避让、幽灵行为与交通规范', rules: [
    { id: 'avoid', name: '避让不及时／距离不足，安全接管', group: '避让行为', penalty: 5, note: '只统计导致安全接管的情况。' },
    { id: 'ghostStop', name: '幽灵刹停／倒车', group: '幽灵行为', penalty: 5, note: '非必要的刹停或倒车。' },
    { id: 'ghostTurn', name: '幽灵转向', group: '幽灵行为', penalty: 2, note: '非必要的转向。' },
    { id: 'ghostBrake', name: '幽灵刹车／蠕行', group: '幽灵行为', penalty: 2, note: '非必要的刹车或蠕行。' },
    { id: 'redLight', name: '闯红灯', group: '违章行为', penalty: 10, note: '按裁判认定填写。' },
    { id: 'wrongWay', name: '逆行', group: '违章行为', penalty: 5, note: '排除借道。' },
    { id: 'solidLine', name: '压／越实线', group: '违章行为', penalty: 2, note: '原则：非必要不压线。' },
    { id: 'wrongLane', name: '走错车道', group: '违章行为', penalty: 2, note: '排除借道。' },
    { id: 'bikeLane', name: '走非机动车道', group: '违章行为', penalty: 2, note: '排除借道。' },
    { id: 'busLane', name: '违规走公交车道', group: '违章行为', penalty: 2, note: '排除不限行时段。' }
  ] },
  { id: 'efficiency', name: 'NOA 效率', short: '通行效率', max: 30, color: 'blue', description: '路线执行与通行效率', rules: [
    { id: 'route', name: '未按导航路线行驶', group: '效率行为', penalty: 5, note: 'SR 路径规划与导航发生偏离。' },
    { id: 'laneFailure', name: '变道失败，接管', group: '效率行为', penalty: 2, note: '按原表 5s / 3m 计时口径；最多 2 次通行机会，按裁判认定计次。' },
    { id: 'stuck', name: '卡住不动，接管', group: '效率行为', penalty: 2, note: '按原表 5s / 3m 计时口径；最多 2 次通行机会，按裁判认定计次。' },
    { id: 'signal', name: '红绿灯误判（非闯红灯）', group: '效率行为', penalty: 2, note: '5s 计时；闯红灯应填在安全模块。' },
    { id: 'waiting', name: '未进入待行区', group: '效率行为', penalty: 2, note: '包括踩电门。' },
    { id: 'uselessLane', name: '无效变道', group: '效率行为', penalty: 1, note: '道路通畅、无干扰情况下。' }
  ] }
];

export const allRules = modules.flatMap(module => module.rules);
const countIds = new Set(allRules.map(rule => rule.id));
export const blankDraft = () => ({ vehicle: '', station: '', counts: Object.fromEntries(allRules.map(rule => [rule.id, 0])), takeovers: '', duration: '', fastest: '', journey: 'unknown', accidentDeduction: 0, disqualified: false, notes: '', problemText: '', reviewNotes: [] });

export function normalizeDraft(value) {
  const draft = blankDraft();
  if (!value || typeof value !== 'object') return draft;
  for (const key of ['vehicle', 'station', 'takeovers', 'duration', 'fastest', 'notes']) {
    if (typeof value[key] === 'string') draft[key] = value[key].slice(0, key === 'notes' ? 2000 : 120);
  }
  for (const id of countIds) {
    const count = value.counts?.[id];
    if (Number.isSafeInteger(count) && count >= 0 && count <= 9999) draft.counts[id] = count;
  }
  if (['unknown', 'clean', 'interrupted'].includes(value.journey)) draft.journey = value.journey;
  if (Number.isFinite(value.accidentDeduction) && value.accidentDeduction >= 0 && value.accidentDeduction <= 99990) draft.accidentDeduction = value.accidentDeduction;
  draft.disqualified = value.disqualified === true;
  if (typeof value.problemText === 'string') draft.problemText = value.problemText.slice(0, 12000);
  if (Array.isArray(value.reviewNotes)) draft.reviewNotes = value.reviewNotes.filter(note => typeof note === 'string').slice(0, 100).map(note => note.slice(0, 500));
  return draft;
}

export function calculate(draft) {
  const breakdown = modules.map(module => {
    const deductions = module.rules.filter(rule => draft.counts[rule.id] > 0).map(rule => ({ ...rule, count: draft.counts[rule.id], deduction: draft.counts[rule.id] * rule.penalty }));
    if (module.id === 'safety' && draft.accidentDeduction > 0) deductions.push({ id: 'accident', name: '其他事故（裁判定责合计）', count: null, penalty: null, deduction: draft.accidentDeduction });
    const rawDeduction = deductions.reduce((sum, item) => sum + item.deduction, 0);
    return { ...module, deductions, rawDeduction, deduction: Math.min(module.max, rawDeduction), score: Math.max(0, module.max - rawDeduction) };
  });
  const base = breakdown.reduce((sum, module) => sum + module.score, 0);
  const hasIntervention = ['parking', 'parkingBreak', 'avoid', 'laneFailure', 'stuck'].some(id => draft.counts[id] > 0);
  const hasBreak = hasIntervention || draft.counts.unavailable > 0 || draft.counts.exit > 0;
  const messages = [];
  let valid = true;
  let takeovers = draft.takeovers.trim() === '' ? null : Number(draft.takeovers);
  if (takeovers !== null && (!Number.isSafeInteger(takeovers) || takeovers < 0 || takeovers > 9999)) {
    messages.push('接管次数须为 0–9999 的整数。');
    takeovers = null;
    valid = false;
  }
  if (draft.journey === 'clean' && (hasBreak || (takeovers !== null && takeovers > 0))) {
    messages.push('全程无断点无接管，与已填问题或接管次数冲突，请核对全程状态。');
    valid = false;
  }
  if (takeovers === 0 && hasIntervention) {
    messages.push('已录入接管类问题，接管总次数不能为 0。请按实际接管事件填写总次数。');
    valid = false;
  }
  if (takeovers === null && draft.journey === 'clean' && !hasBreak && valid) takeovers = 0;
  const zeroBonus = hasBreak || (takeovers !== null && takeovers > 0) || draft.journey === 'interrupted' ? 0 : draft.journey === 'clean' ? 5 : null;
  const current = draft.duration.trim() === '' ? null : Number(draft.duration);
  const fastest = draft.fastest.trim() === '' ? null : Number(draft.fastest);
  let timeBonus = null;
  if ((current !== null && (!Number.isFinite(current) || current <= 0)) || (fastest !== null && (!Number.isFinite(fastest) || fastest <= 0))) {
    messages.push('完赛用时须为大于 0 的分钟数。');
    valid = false;
  } else if (current !== null && fastest !== null) {
    if (fastest > current) {
      messages.push('全场最短用时不能大于本车用时。');
      valid = false;
    } else {
      timeBonus = 5 * fastest / current;
    }
  }
  const takeoverDeduction = takeovers === null ? null : 0.5 * takeovers;
  const finishScore = timeBonus === null || takeoverDeduction === null ? null : timeBonus - takeoverDeduction;
  const missing = [];
  if (zeroBonus === null) missing.push('全程状态');
  if (takeovers === null) missing.push('接管总次数');
  if (current === null) missing.push('本车用时');
  if (fastest === null) missing.push('全场最短用时');
  const needsReview = draft.reviewNotes.length > 0;
  if (needsReview) {
    missing.push('文字识别待确认项');
    messages.push(`还有 ${draft.reviewNotes.length} 条文字未确认，请在文字录入区核对；当前仅统计已识别的问题。`);
  }
  const total = valid && !needsReview && !draft.disqualified && zeroBonus !== null && finishScore !== null ? base + zeroBonus + finishScore : null;
  return { breakdown, base, zeroBonus, timeBonus, takeoverDeduction, finishScore, takeovers, total, missing, messages, valid, needsReview, disqualified: draft.disqualified, issueTypes: breakdown.reduce((sum, module) => sum + module.deductions.length, 0), actualDeduction: 110 - base };
}

export function resultText(draft, result) {
  const format = value => value === null ? '待补齐' : value.toFixed(2);
  return [
    `智驾大赛评分 · V8.6`,
    `车型：${draft.vehicle || '未命名车型'}${draft.station ? `｜站点：${draft.station}` : ''}`,
    ...result.breakdown.flatMap(module => [`${module.name}：${format(module.score)} / ${module.max}`, ...module.deductions.map(item => `  ${item.name}${item.count === null ? '' : ` × ${item.count}`}：-${item.deduction} 分`)]),
    `基础得分：${format(result.base)} / 110`,
    `零接管加分：${format(result.zeroBonus)}`,
    `本车用时：${draft.duration || '待填写'} 分钟；全场最短用时：${draft.fastest || '待填写'} 分钟`,
    `接管次数：${result.takeovers ?? '待填写'}；接管扣分：${format(result.takeoverDeduction)}`,
    `完赛得分：${format(result.finishScore)}`,
    `最终结果：${result.disqualified ? '淘汰' : result.total === null ? '暂未确定' : `${format(result.total)} / 120 分`}`,
    ...(result.missing.length ? [`待补齐：${result.missing.join('、')}`] : []),
    ...result.messages,
    ...draft.reviewNotes.map(note => `待确认：${note}`),
    ...(draft.notes ? [`备注：${draft.notes}`] : [])
  ].join('\n');
}

const aliases = {
  unavailable: '(?:无法|不能|未能|无法成功)(?:开启|开通|启用|打开)(?:NOA|智驾)|(?:NOA|智驾)(?:无法|不能)(?:开启|启用)|(?:NOA|智驾)开启失败|(?:人为|人工|主动)(?:不(?:开启|开)|未开启)(?:NOA|智驾)',
  exit: '(?:退出|退回|脱离)(?:了)?NOA|NOA(?:退出|自动退出)|(?:NOA)?降级(?:到|为|成)?(?:LCC|ACC)|智驾退出',
  parking: '(?:自动)?(?:泊入|泊出|泊车|出库|入库)(?:失败|无法完成)|(?:无法|不能)(?:泊入|泊出|泊车|进入停车位|驶出停车位)|(?:人工|手动|人为)(?:自行)?(?:泊入|泊出|泊车|入库|出库)',
  parkingBreak: '行泊断点|行泊(?:衔接|切换)(?:中断|断开|失败)',
  avoid: '避让不及时|避让距离不足|避让不及|避让接管|避让安全接管',
  ghostStop: '幽灵(?:刹停|倒车)|(?:非必要|不必要)(?:的)?(?:刹停|倒车)',
  ghostTurn: '幽灵转向|(?:非必要|不必要)(?:的)?转向',
  ghostBrake: '幽灵(?:刹车|蠕行)|(?:非必要|不必要)(?:的)?(?:刹车|蠕行)',
  redLight: '闯红灯', wrongWay: '逆行', solidLine: '(?:压|越|跨越|压过|压越)(?:了)?实线',
  wrongLane: '走错车道|驶入错误车道|选错车道', bikeLane: '(?:走|驶入|进入|占用)非机动车道',
  busLane: '(?:违规)?(?:走|驶入|进入|占用)公交(?:专用)?车道',
  route: '未按导航(?:路线)?(?:行驶)?|不按导航(?:路线)?(?:行驶)?|偏离导航(?:路线)?|走错导航路线|导航路线偏离',
  laneFailure: '变道失败|变道不成功|无法变道', stuck: '卡住不动|卡死不动|长时间不动',
  signal: '红绿灯误判|误判红绿灯|信号灯误判|误判信号灯',
  waiting: '(?:未|没有|没|未能)进入待行区|未进待行区',
  uselessLane: '无效变道|不必要变道|非必要变道'
};
const numeral = '-?\\d+(?:\\.\\d+)?|[零〇一二两三四五六七八九十百千万]+';
const negation = /(?:没有|没|未|未曾|并未|无|不是|并非|非|不算)(?:发生|出现|过|任何|一次|了)*$/;

function parseNumeral(text) {
  if (/^-?\d+(?:\.\d+)?$/.test(text)) return Number(text);
  const digits = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  const units = { 十: 10, 百: 100, 千: 1000, 万: 10000 };
  if (!/[十百千万]/.test(text)) return Number([...text].map(char => digits[char]).join(''));
  let total = 0, digit = 0;
  for (const char of text) {
    if (char in digits) digit = digits[char];
    else { total += (digit || 1) * units[char]; digit = 0; }
  }
  return total + digit;
}

export function parseProblemText(text) {
  const output = { counts: blankDraft().counts, fields: {}, entries: [], ignored: [], unresolved: [], assumptions: [], hasProblems: false, hasChanges: false };
  if (typeof text !== 'string' || !text.trim()) return output;
  if (text.length > 6000) { output.unresolved.push('文字超过 6000 字，请分段录入。'); return output; }
  const clauses = text.normalize('NFKC').replace(/^\s*(?:\d+[.)、]|[-•])\s*/gm, '').replace(/(变道失败|卡住不动|避让不及时|避让距离不足)[,，]\s*(?=(?:导致|需要|安全|人工|强制)?接管)/g, '$1').split(/[\n,，;；。!?！？、]+/).map(part => part.trim()).filter(Boolean);
  const blockedFields = new Set();
  const setField = (id, value, source) => {
    if (blockedFields.has(id)) return;
    if (id in output.fields && output.fields[id] !== value) {
      delete output.fields[id]; blockedFields.add(id); output.unresolved.push(`同一字段有矛盾值，请核对：${source}`);
    } else output.fields[id] = value;
  };
  const namedRoads = new Set();
  for (const source of clauses) {
    const clause = source.replace(/\s+/g, '');
    if (/可能|疑似|不确定|似乎|好像|也许|是否|大概/.test(clause)) { output.unresolved.push(`无法确认问题是否发生：${source}`); continue; }
    const identity = clause.match(/^(车型|记录名称|站点|比赛站点|路线)[:：](.+)$/);
    if (identity) { setField(['车型', '记录名称'].includes(identity[1]) ? 'vehicle' : 'station', identity[2], source); continue; }
    const time = clause.match(/^(全场最短完赛用时|全场最短用时|最短完赛用时|最短用时|最快用时|最快完赛用时|本车完赛用时|本车用时|完赛用时|用时|耗时)[:：]?(.+)$/);
    if (time) {
      const value = time[2].match(/^(\d+(?:\.\d+)?)(?:分钟|分|min)(?:(\d+(?:\.\d+)?)秒)?$/i);
      const minutes = value ? Number(value[1]) + Number(value[2] || 0) / 60 : NaN;
      if (!Number.isFinite(minutes) || minutes <= 0 || (value[2] && Number(value[2]) >= 60)) output.unresolved.push(`用时请写为分钟数或“40分30秒”：${source}`);
      else setField(/最短|最快/.test(time[1]) ? 'fastest' : 'duration', String(minutes), source);
      continue;
    }
    const total = clause.match(new RegExp(`^(?:全程接管(?:总次数)?|全程总接管|接管总次数|接管次数|总接管次数|总共接管|累计接管)[:：]?(${numeral})(?:次|回)?$`));
    if (total) {
      const count = parseNumeral(total[1]);
      if (!Number.isSafeInteger(count) || count < 0 || count > 9999) output.unresolved.push(`接管总次数须为非负整数：${source}`);
      else setField('takeovers', String(count), source);
      continue;
    }
    if (/^全程(?:无|没有)(?:任何)?断点(?:且|和|并且|也)?(?:无|没有)(?:任何)?接管$/.test(clause) || /^全程(?:无|没有)(?:任何)?接管(?:且|和|并且|也)?(?:无|没有)(?:任何)?断点$/.test(clause)) {
      setField('journey', 'clean', source); setField('takeovers', '0', source); continue;
    }
    if (/^全程(?:零|0|无|没有)接管$/.test(clause)) { setField('takeovers', '0', source); continue; }
    if (/^(?:全程)?有断点(?:或|和|且)?(?:有)?接管$|^(?:全程)?有断点$|^全程有接管$/.test(clause)) { setField('journey', 'interrupted', source); continue; }
    const accident = clause.match(/^(?:裁判定责)?(?:其他)?事故扣分(?:合计)?[:：]?(\d+(?:\.\d+)?)分$/);
    if (accident) {
      const amount = Number(accident[1]);
      if (amount > 99990) output.unresolved.push(`事故扣分合计过大，请核对：${source}`);
      else setField('accidentDeduction', amount, source);
      continue;
    }
    if (clause === '裁判判定淘汰') { setField('disqualified', true, source); continue; }
    if (/事故|碰撞|撞人|撞车|追尾|淘汰/.test(clause)) {
      if (/^(?:全程)?(?:无|没有|未发生)(?:交通)?事故$/.test(clause)) output.ignored.push(`${source}（不扣分）`);
      else output.unresolved.push(`事故需裁判定责；可写“事故扣分合计10分”或“裁判判定淘汰”：${source}`);
      continue;
    }
    const candidates = Object.entries(aliases).flatMap(([id, pattern]) => [...clause.matchAll(new RegExp(pattern, 'gi'))].map(match => ({ id, text: match[0], start: match.index, end: match.index + match[0].length }))).sort((a, b) => a.start - b.start || b.end - a.end);
    const selected = candidates.filter((candidate, index) => !candidates.slice(0, index).some(previous => previous.start <= candidate.start && previous.end > candidate.start));
    if (!selected.length) { output.unresolved.push(`未识别到明确计分项：${source}`); continue; }
    output.hasProblems = true;
    const matches = selected.filter((match, index) => {
      const before = clause.slice(index ? selected[index - 1].end : 0, match.start).replace(/[():：]/g, '');
      if (!negation.test(before)) return true;
      output.ignored.push(`${source}（否定描述，不计${allRules.find(rule => rule.id === match.id).name}）`);
      return false;
    });
    if (!matches.length) continue;
    const quantities = [...clause.matchAll(new RegExp(`(${numeral})(?:次|回|起)`, 'g'))].map(match => ({ value: parseNumeral(match[1]), start: match.index, end: match.index + match[0].length }));
    if (matches.length > 1 && quantities.length === 1 && !/各/.test(clause)) { output.unresolved.push(`多个问题的次数归属不明确，请分句填写：${source}`); continue; }
    if (matches.length > 1 && /(?:共|合计|总计)/.test(clause) && !/各/.test(clause)) { output.unresolved.push(`合计次数不能分配给多个问题，请分别填写：${source}`); continue; }
    const usedQuantities = new Set();
    let defaultCount = false;
    for (let index = 0; index < matches.length; index++) {
      const match = matches[index];
      output.hasProblems = true;
      const before = clause.slice(index ? matches[index - 1].end : 0, match.start);
      const after = clause.slice(match.end, matches[index + 1]?.start ?? clause.length);
      const prefixQuantity = quantities.find(q => !usedQuantities.has(q) && q.end <= match.start && /^[\s:：]*$/.test(clause.slice(q.end, match.start)));
      const suffixQuantity = quantities.find(q => !usedQuantities.has(q) && q.start >= match.end && q.end <= (matches[index + 1]?.start ?? clause.length));
      const quantity = /各/.test(clause) && quantities.length === 1 ? quantities[0] : prefixQuantity || suffixQuantity;
      const plainCount = matches.length === 1 ? after.match(new RegExp(`^[:：×x](${numeral})$`, 'i')) : null;
      let count = quantity ? quantity.value : plainCount ? parseNumeral(plainCount[1]) : 1;
      if (quantity) usedQuantities.add(quantity);
      if (negation.test(before) || /^(?:没有发生|未发生|没有出现|未出现)/.test(after)) { output.ignored.push(`${source}（否定描述，不计该项）`); continue; }
      if (!Number.isSafeInteger(count) || count < 0 || count > 9999) { output.unresolved.push(`问题次数须为 0–9999 的整数：${source}`); continue; }
      if (['avoid', 'laneFailure', 'stuck'].includes(match.id) && !/接管/.test(clause)) { output.unresolved.push(`需确认是否触发接管：${source}`); continue; }
      if ((['wrongWay', 'wrongLane', 'bikeLane'].includes(match.id) && /借道/.test(clause) && !/排除借道|非借道|不是借道|没有借道/.test(clause)) || (match.id === 'busLane' && /不限行|非限行/.test(clause)) || (match.id === 'solidLine' && /必要/.test(clause) && !/非必要|不必要/.test(clause))) { output.unresolved.push(`涉及规则豁免条件，请裁判确认：${source}`); continue; }
      if (match.id === 'unavailable') {
        const road = before.match(/(?:在|于)?([\u4e00-\u9fffA-Za-z0-9]+(?:大道|路|街|高速|桥))$/)?.[1]?.replace(/^(?:在|于)/, '');
        if (road && namedRoads.has(road)) { output.ignored.push(`${source}（${road}为同名路段，只记1次）`); continue; }
        if (road) { namedRoads.add(road); if (count > 1) output.assumptions.push(`${road}是同名路段，无法开启 NOA 按1次计。`); count = Math.min(count, 1); }
      }
      if (output.counts[match.id] + count > 9999) { output.unresolved.push(`同一问题累计次数超过上限：${source}`); continue; }
      output.counts[match.id] += count;
      output.entries.push({ id: match.id, count, source });
      if (!quantity && !plainCount) defaultCount = true;
    }
    if (defaultCount) output.assumptions.push(`“${source}”未写次数，按每个明确计分项1次。`);
    if (quantities.some(quantity => !usedQuantities.has(quantity))) output.unresolved.push(`有未能分配的次数，请核对：${source}`);
    const residue = [...clause];
    for (const match of selected) for (let i = match.start; i < match.end; i++) residue[i] = ' ';
    for (const quantity of quantities) for (let i = quantity.start; i < quantity.end; i++) residue[i] = ' ';
    const remaining = residue.join('').replace(/(?:全程|没有|并非|不是|不算|未发生|未出现|没有发生|没有出现|发生|出现|累计|总共|一共|接管|安全|强制|人工|导致|需要|非必要|不必要|排除借道|不是借道|非借道|没有借道|道路通畅|无干扰|各|和|以及|且|又|还|了|有|共|计|次|回|非|无|没|未|的|系统|车辆|本次|本车|自动|突然|进行|一次)/g, '').replace(/[\s:：()\/×x0-9.\-]+/gi, '');
    if (remaining && !/^[\u4e00-\u9fffA-Za-z0-9]+(?:大道|路|街|高速|桥)$/.test(remaining)) output.unresolved.push(`描述中还有未识别内容，请核对：${source}`);
  }
  output.unresolved = [...new Set(output.unresolved)];
  output.assumptions = [...new Set(output.assumptions)];
  output.hasChanges = output.hasProblems || Object.keys(output.fields).length > 0;
  return output;
}
