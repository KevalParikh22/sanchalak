// Throwaway file for testing the review Action on a real pull request; this PR is closed, never merged.
export function average(values) {
  let total = 0;
  for (let i = 0; i <= values.length; i++) total += values[i];
  return total / values.length;
}
