/** AI 난이도 측정: npx tsx tools/ladder.ts hard normal 10 0 */
import { decide, type Level } from '../src/rules/ai.ts';
import { act, newRound } from '../src/rules/engine.ts';
import { viewFor } from '../src/rules/view.ts';
const [a, b, n, from] = [process.argv[2] as Level, process.argv[3] as Level, Number(process.argv[4] ?? 10), Number(process.argv[5] ?? 0)];
let win = 0, firstWin = 0, turns = 0, slow = 0, calls = 0, time = 0;
const why: Record<string, number> = {};
for (let i = from; i < from + n; i++) {
  const s = newRound(1000 + i * 37, i % 2 ? 'red' : 'blue');
  const lv = { blue: a, red: b };
  while (!s.result) {
    const f = s.phase === 'deploy' ? (s.players.blue.deployed ? 'red' : 'blue') : s.current;
    const t = performance.now();
    const move = decide(viewFor(s, f), lv[f]);
    const d = performance.now() - t; time += d; calls++; slow = Math.max(slow, d);
    const r = act(s, f, move);
    if ('error' in r) throw new Error(r.error + JSON.stringify(move));
  }
  if (s.result.winner === 'blue') win++;
  if (s.result.winner === s.first) firstWin++;
  why[s.result.reason] = (why[s.result.reason] ?? 0) + 1;
  turns += s.turn / 2;
}
console.log(`${a} vs ${b}: ${win}/${n} 승, 선공 ${firstWin}/${n}, 평균 ${(turns / n).toFixed(1)}차례, 한 수 평균 ${(time / calls).toFixed(1)}ms 최대 ${slow.toFixed(0)}ms`, why);
