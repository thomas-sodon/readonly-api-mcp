import { startMockApi } from './api.js';

const port = Number(process.env.MOCK_PORT ?? 4010);
const token = process.env.MOCK_TOKEN ?? 'demo-token';

const api = await startMockApi({ port, token });
console.log(`Mock back-office API on ${api.url}`);
console.log(`Token: ${api.token}`);
console.log('Point the MCP server at it with:');
console.log(`  API_BASE_URL=${api.url} API_TOKEN=${api.token}`);
console.log('Press Ctrl+C to stop.');

const stop = () => void api.close().then(() => process.exit(0));
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
