// Faster drop-in for makefun-diff 1.0.0: returns the same patch string for every { old, new } input.
// Same rule: lines cut after every \n; common prefix then suffix kept; between them Myers's greedy
// search (furthest into the old text per diagonal, deletion wins ties, no edge pruning, snakes
// followed fully, first path to both ends wins); hunks with 3 context lines, runs <=6 apart merged.

const KEEP = 0, DELETE = 1, INSERT = 2;

function tokenize(text) {
  const lines = [];
  let start = 0;
  for (;;) {
    const i = text.indexOf('\n', start);
    if (i === -1) break;
    lines.push(text.slice(start, i + 1));
    start = i + 1;
  }
  if (start < text.length) lines.push(text.slice(start));
  return lines;
}

// Edit runs [{kind, count}] for id arrays a (old) and b (new), by the greedy Myers rule above.
function editRuns(a, b) {
  const N = a.length, M = b.length;
  if (N === 0 && M === 0) return [];
  if (N === 0) return [{ kind: INSERT, count: M }];
  if (M === 0) return [{ kind: DELETE, count: N }];
  const maxD = N + M;
  const offset = maxD + 1;
  const width = 2 * maxD + 3;
  const V = new Int32Array(width).fill(-1);
  const trace = []; // per d: {k0, v: Int32Array of x for k=k0..k0+len-1 step 2}
  let foundD = -1;
  // d = 0: snake from (0,0)
  {
    let x = 0, y = 0;
    while (x < N && y < M && a[x] === b[y]) { x++; y++; }
    V[offset] = x;
    trace.push({ k0: 0, v: Int32Array.of(x) });
    if (x >= N && y >= M) foundD = 0;
  }
  for (let d = 1; d <= maxD && foundD === -1; d++) {
    let kStart = Math.max(-d, -M);
    if (((kStart - d) & 1) !== 0) kStart++;
    const kEnd = Math.min(d, N);
    const slice = new Int32Array(((kEnd - kStart) >> 1) + 1).fill(-1);
    for (let k = kStart; k <= kEnd; k += 2) {
      const delX = V[offset + k - 1]; // furthest x on diagonal k-1 at d-1 (deletion candidate source)
      const insX = V[offset + k + 1]; // furthest x on diagonal k+1 at d-1 (insertion candidate source)
      const canDel = delX >= 0 && delX < N;
      const canIns = insX >= 0 && (insX - (k + 1)) < M;
      if (!canDel && !canIns) continue;
      let x;
      if (canDel && (!canIns || delX + 1 >= insX)) x = delX + 1;
      else x = insX;
      let y = x - k;
      while (x < N && y < M && a[x] === b[y]) { x++; y++; }
      V[offset + k] = x;
      slice[(k - kStart) >> 1] = x;
      if (x >= N && y >= M) { foundD = d; break; }
    }
    trace.push({ k0: kStart, v: slice });
  }
  if (foundD === -1) throw new Error('diff: search ended without reaching both ends');
  // Backtrack from (N, M) at foundD, recomputing each step's choice with the same tie-break.
  const steps = []; // reversed: {kind, count}
  let x = N, y = M;
  const push = (kind, count) => { if (count > 0) steps.push({ kind, count }); };
  for (let d = foundD; d >= 1; d--) {
    const k = x - y;
    const prev = trace[d - 1];
    const getPrev = (kk) => {
      const i = (kk - prev.k0) >> 1;
      return (i >= 0 && i < prev.v.length && ((kk - prev.k0) & 1) === 0) ? prev.v[i] : -1;
    };
    const delX = getPrev(k - 1);
    const insX = getPrev(k + 1);
    const canDel = delX >= 0 && delX < N;
    const canIns = insX >= 0 && (insX - (k + 1)) < M;
    let prevX, prevY, kind;
    if (canDel && (!canIns || delX + 1 >= insX)) { prevX = delX; prevY = delX - (k - 1); kind = DELETE; }
    else { prevX = insX; prevY = insX - (k + 1); kind = INSERT; }
    const moveX = kind === DELETE ? prevX + 1 : prevX;
    push(KEEP, x - moveX);
    push(kind, 1);
    x = prevX; y = prevY;
  }
  push(KEEP, x);
  steps.reverse();
  // Merge consecutive runs of the same kind.
  const runs = [];
  for (const s of steps) {
    const last = runs[runs.length - 1];
    if (last && last.kind === s.kind) last.count += s.count;
    else runs.push({ kind: s.kind, count: s.count });
  }
  return runs;
}

function written(op, line) {
  return line.endsWith('\n') ? op + line : op + line + '\n%\n';
}

export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const a = tokenize(input.old);
  const b = tokenize(input.new);
  const n = a.length, m = b.length;
  const ids = new Map();
  const idOf = (s) => { let v = ids.get(s); if (v === undefined) { v = ids.size; ids.set(s, v); } return v; };
  const ai = new Int32Array(n), bi = new Int32Array(m);
  for (let i = 0; i < n; i++) ai[i] = idOf(a[i]);
  for (let i = 0; i < m; i++) bi[i] = idOf(b[i]);
  let prefix = 0;
  while (prefix < n && prefix < m && ai[prefix] === bi[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && ai[n - 1 - suffix] === bi[m - 1 - suffix]) suffix++;
  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  for (const r of editRuns(ai.subarray(prefix, n - suffix), bi.subarray(prefix, m - suffix))) runs.push(r);
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  const changes = [];
  let o = 0, p = 0, deleted = 0, inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) { o += r.count; p += r.count; continue; }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) { c = { o, p, dels: 0, ins: 0 }; changes.push(c); }
    if (r.kind === DELETE) { c.dels += r.count; o += r.count; deleted += r.count; }
    else { c.ins += r.count; p += r.count; inserted += r.count; }
  }
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h && h[h.length - 1];
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 6) h.push(c);
    else hunks.push([c]);
  }
  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0], last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - 3);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(3, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written('=', a[at]));
      for (let i = 0; i < c.dels; i++) out.push(written('-', a[c.o + i]));
      for (let i = 0; i < c.ins; i++) out.push(written('+', b[c.p + i]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', a[at]));
  }
  return out.join('');
}
