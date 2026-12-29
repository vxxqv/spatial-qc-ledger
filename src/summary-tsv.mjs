/** Serialise a numeric stage summary with empty cells for absent transitions. */
export function summaryTsv({ stages }) {
  const columns = Object.keys(stages[0]);
  const lines = [columns.join('\t')];
  for (const row of stages) {
    lines.push(columns.map((column) => row[column]).join('\t'));
  }
  return lines.join('\n') + '\n';
}
