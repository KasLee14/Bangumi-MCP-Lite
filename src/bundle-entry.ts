import { startStdioServer } from './server.js';

startStdioServer().catch((err) => {
  const msg = err instanceof Error ? err.stack || err.message : String(err);
  process.stderr.write(`bangumi-mcp startup failed: ${msg}\n`);
  process.exitCode = 1;
});
