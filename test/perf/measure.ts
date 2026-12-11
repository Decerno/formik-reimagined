declare const process: { env: { PERF_BUDGET_SCALE?: string } };

const budgetScale = Number(process.env.PERF_BUDGET_SCALE ?? '1');

const results: { scenario: string; medianMs: number; budgetMs?: number }[] = [];

export function median(samples: number[]): number {
  const sorted = [...samples].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

export function measure(
  run: () => void,
  { warmup = 1, samples = 3 }: { warmup?: number; samples?: number } = {}
): number {
  for (let i = 0; i < warmup; i += 1) {
    run();
  }
  const durations: number[] = [];
  for (let i = 0; i < samples; i += 1) {
    const start = performance.now();
    run();
    durations.push(performance.now() - start);
  }
  return median(durations);
}

/**
 * Budgets catch order-of-magnitude regressions, not small drifts: they sit
 * well above local timings. Set PERF_BUDGET_SCALE to stretch them on slow
 * machines.
 */
export function expectWithinBudget(
  scenario: string,
  run: () => void,
  budgetMs: number
): number {
  const medianMs = measure(run);
  const scaledBudget = budgetMs * budgetScale;
  results.push({ scenario, medianMs, budgetMs: scaledBudget });
  expect(medianMs).toBeLessThan(scaledBudget);
  return medianMs;
}

/**
 * Quadrupling the input of a linear operation should take about 4x as long;
 * a quadratic one takes about 16x. The threshold sits between the two, so the
 * check is independent of machine speed.
 */
export function expectLinearScaling(
  scenario: string,
  runForSize: (size: number) => () => void,
  baseSize: number
): void {
  const small = measure(runForSize(baseSize));
  const large = measure(runForSize(baseSize * 4));
  results.push({ scenario: `${scenario} (n=${baseSize})`, medianMs: small });
  results.push({
    scenario: `${scenario} (n=${baseSize * 4})`,
    medianMs: large,
  });
  expect(large / small).toBeLessThan(8);
}

export function reportResults(title: string): void {
  if (results.length === 0) {
    return;
  }
  const lines = results.map(
    ({ scenario, medianMs, budgetMs }) =>
      `  ${scenario.padEnd(60)} ${medianMs.toFixed(1).padStart(8)} ms` +
      (budgetMs === undefined ? '' : `  (budget ${budgetMs} ms)`)
  );
  console.log(`${title}\n${lines.join('\n')}`);
  results.length = 0;
}
