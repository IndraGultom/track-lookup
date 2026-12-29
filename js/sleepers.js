// Counting ineffective sleepers. In a pattern, true means ineffective.

const size = c => c.end - c.start;

// Runs of ineffective sleepers, joining runs split by fewer effective ones than the larger run.
function joinedClusters(pattern) {
  const clusters = [];
  pattern.forEach((bad, i) => {
    if (!bad) return;
    const last = clusters.at(-1);
    if (last && last.end === i) last.end++;
    else clusters.push({ start: i, end: i + 1 });
  });
  for (let i = 0; i < clusters.length - 1;) {
    const [a, b] = [clusters[i], clusters[i + 1]];
    if (b.start - a.end < Math.max(size(a), size(b))) {
      clusters.splice(i, 2, { start: a.start, end: b.end });
      i = 0; // a bigger cluster may now reach one it could not before
    } else i++;
  }
  return clusters;
}

export const longestCluster = pattern => Math.max(0, ...joinedClusters(pattern).map(size));

/** The pattern with the effective sleepers inside each joined run also counted as ineffective. */
export const fillClusters = pattern => {
  const clusters = joinedClusters(pattern);
  return pattern.map((_, i) => clusters.some(c => i >= c.start && i < c.end));
};

/** Most ineffective sleepers in any 20 in a row. */
export function worstPer20(pattern) {
  const count = start => pattern.slice(start, start + 20).filter(Boolean).length;
  return Math.max(...pattern.map((_, i) => count(i)), 0);
}
