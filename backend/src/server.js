import { app } from './app.js';
import { config } from './config.js';
import { recoverStaleRuns } from './automation/worker.js';
import { recoverStalePerfRuns } from './performance/runner.js';

app.listen(config.port, () => console.log(`API listening on http://localhost:${config.port}`));
recoverStalePerfRuns().catch(() => {});
recoverStaleRuns().catch((e) => console.error('Could not tidy old automation runs:', e.message));
