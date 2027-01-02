// Small job kinds for the pool's own tests (tests/jobs-pool.test.mjs) and the tools that check a build serves workers: echo hands its arguments back (their
// buffers transferred both ways), spin steps a generator n times (a long job to cancel or to queue behind).
export function echo(args) { return args; }
export function* spin({ n = 1e6, v = 0 }) { let x = v; for (let i = 0; i < n; i++) { x = (x * 1103515245 + 12345) >>> 0; if ((i & 1023) === 0) yield; } return x; }
