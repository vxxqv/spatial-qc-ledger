/** Derive aggregate rows from a reconciled ledger. No raw IDs are returned. */
export function stageSummary(ledger) {
  const first = ledger.stages[0];
  const firstExits = new Map();
  for (const spot of ledger.spots) {
    if (spot.firstStage !== first.id || !spot.firstExit) continue;
    const id = spot.firstExit.to;
    firstExits.set(id, (firstExits.get(id) ?? 0) + 1);
  }
  let uninterrupted = first.rows;
  let original = first.rows;
  const originalChange = new Map();
  for (const spot of ledger.spots) {
    if (spot.firstStage !== first.id) continue;
    for (const event of spot.events) {
      const adjustment = event.kind === 'exit' ? -1 : 1;
      originalChange.set(event.to, (originalChange.get(event.to) ?? 0) + adjustment);
    }
  }
  return {
    format: 'spatial-qc-ledger/summary-v1',
    stages: ledger.stages.map(({ rows }, index) => {
      const step = ledger.transitions[index - 1];
      if (step) {
        uninterrupted -= firstExits.get(step.to) ?? 0;
        original += originalChange.get(step.to) ?? 0;
      }
      const changes = step ? step.exited + step.reentered : 0;
      const missing = step ? step.unknownExits + step.unknownReentries : 0;
      return {
        stage: index + 1, rows, original,
        netChange: step ? rows - ledger.stages[index - 1].rows : null,
        retained: step?.retained ?? null, exited: step?.exited ?? null,
        reentered: step?.reentered ?? null, lateEntries: step?.lateEntries ?? null,
        documented: step ? changes - missing : null,
        missing: step ? missing : null, uninterrupted,
      };
    }),
  };
}
