// The job kinds the workers run (src/jobs/pool.js, src/jobs/worker.js): a name, the module that has it and its export. Each is the same function (or a thin
// wrapper over the same generators) the main thread runs, so a job's result is the same bytes either way. A kind's module is loaded on its first job.
export const KINDS = {
  'world-plates': { load: () => import('./world-jobs.js'), fn: 'worldPlates' },
  'world-base': { load: () => import('./world-jobs.js'), fn: 'worldBase' },
  'world-hi': { load: () => import('./world-jobs.js'), fn: 'worldHi' },
  'plain-tex': { load: () => import('./world-jobs.js'), fn: 'plainTex' },
  'sim-chunk': { load: () => import('./sim-jobs.js'), fn: 'simChunk' },
  echo: { load: () => import('./test-jobs.js'), fn: 'echo' },
  spin: { load: () => import('./test-jobs.js'), fn: 'spin' },
};
