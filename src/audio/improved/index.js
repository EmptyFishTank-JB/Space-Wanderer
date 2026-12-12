// The improved versions of four tracks, listed (no Web Audio here): each is a separate entry next to its original on
// the audio test page, labeled "(improved)". The originals are untouched and remain the default; these play only
// there until the player has heard them. `module` is relative to src/audio/improved/ (and, for the tools, to src/audio/improved).
export const IMPROVED = [
  { id: 'improved-mood-explore', of: 'mood-explore', module: 'explore-v2.js', cls: 'ExploreScoreV2' },
  { id: 'improved-score-cosmic', of: 'score-cosmic', module: 'cosmic-v2.js', cls: 'CosmicScoreV2' },
  { id: 'improved-score-last-stand', of: 'score-last-stand', module: 'last-stand-v2.js', cls: 'LastStandScoreV2' },
  { id: 'improved-score-mining', of: 'score-mining', module: 'mining-v2.js', cls: 'MiningScoreV2' },
];
