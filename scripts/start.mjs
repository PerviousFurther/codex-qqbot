import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { serveSnowMaintenance } from '../lib/snowluma-maintenance.mjs';
import { configureWebAccess } from '../lib/web-access-policy.mjs';
import { Store } from '../lib/store.mjs';
import { AgentRouter } from '../lib/agent-router.mjs';
import { CodexDriver } from '../lib/codex-driver.mjs';
import { AgyDriver, AGY_CREDENTIAL_ENV, parseAgyModels } from '../lib/agy-driver.mjs';
import { ClaudeDriver, parseClaudeModels } from '../lib/claude-driver.mjs';
import { VideoController } from '../lib/controller.mjs';
import { SnowLumaChannel } from '../lib/snowluma-channel.mjs';
import { qqId, snowIdentity } from '../lib/snowluma-identity.mjs';
import { snowEndpoint } from '../lib/snowluma-transport.mjs';

process.umask(0o077);
let controller, channel, closing, closeMaintenance;
async function close() {
  if (closing) return closing;
  const channelStop = channel?.stop();
  closing = (async () => { await closeMaintenance?.(); await controller?.close(); await channelStop; })();
  return closing;
}
process.once('SIGINT', () => { void close(); });
process.once('SIGTERM', () => { void close(); });
try {
  // Explicit operator binding is mandatory. Retained admin.json/OpenIDs and
  // first-message claims cannot authorize this ordinary-account transport.
  const account = qqId(process.env.SNOWLUMA_ACCOUNT_ID);
  const admins = [...new Set((process.env.SNOWLUMA_ADMIN_QQS ?? '').split(',').map(x => x.trim()).filter(Boolean))]
    .map(value => snowIdentity(account, value));
  if (!admins.length || admins.includes(snowIdentity(account, account))) throw new Error('SNOWLUMA_ADMIN_BINDING_REQUIRED');
  const wsUrl = snowEndpoint(process.env.SNOWLUMA_WS_URL ?? 'ws://snowluma:3001/', 'ws:');
  const httpUrl = snowEndpoint(process.env.SNOWLUMA_HTTP_URL ?? 'http://snowluma:3000/', 'http:');
  if (!process.env.SNOWLUMA_WS_TOKEN?.trim() || !process.env.SNOWLUMA_HTTP_TOKEN?.trim()) throw new Error('SNOWLUMA_TOKEN_REQUIRED');
  process.env.WATCH_ADMIN_IDS = admins.join(',');
  const dataDir = process.env.WATCH_DATA_DIR ?? '.state';
  const store = new Store(dataDir); configureWebAccess(store.root);
  const drivers = [new CodexDriver({ dataDir, codexHome: process.env.WATCH_CODEX_HOME ?? '.auth/codex' })];
  const agyHome = process.env.WATCH_AGY_HOME ?? '.auth/agy';
  const agyToken = join(agyHome, '.gemini', 'antigravity-cli', 'antigravity-oauth-token');
  const agyModelsRaw = process.env.WATCH_AGY_MODELS?.trim() ?? '';
  if (process.env.WATCH_AGY_ENABLED === 'true'
    || (process.env.WATCH_AGY_ENABLED !== 'false'
      && (agyModelsRaw || existsSync(agyToken) || AGY_CREDENTIAL_ENV.some(name => process.env[name]?.trim())))) {
    drivers.push(new AgyDriver({
      dataDir,
      agyHome,
      command: process.env.WATCH_AGY_COMMAND ?? 'agy',
      models: agyModelsRaw ? parseAgyModels(agyModelsRaw) : null,
    }));
  }
  if (process.env.WATCH_CLAUDE_ENABLED === 'true') {
    drivers.push(new ClaudeDriver({
      dataDir,
      claudeHome: process.env.WATCH_CLAUDE_HOME ?? '.auth/claude',
      command: process.env.WATCH_CLAUDE_COMMAND ?? 'claude',
      models: parseClaudeModels(process.env.WATCH_CLAUDE_MODELS),
    }));
  }
  const adapter = new AgentRouter({ drivers, defaultProvider: 'codex' });
  controller = new VideoController({ adapter, store, admins });
  controller.on('state', event => console.error(JSON.stringify(event)));
  channel = new SnowLumaChannel({ account, wsUrl, wsToken: process.env.SNOWLUMA_WS_TOKEN, httpUrl,
    httpToken: process.env.SNOWLUMA_HTTP_TOKEN, controller,
    onState: (state, details = {}) => console.error(JSON.stringify({ channel: 'snowluma', state, ...details })) });
  await channel.start();
  if (!closing) { await controller.start(); await channel.activate();
    closeMaintenance = await serveSnowMaintenance(join(store.root, 'snowluma-maintenance.sock'), channel.drain);
  }
} catch (error) {
  const reason = /^[A-Z][A-Z0-9_]{2,79}$/.test(error?.message ?? '') ? error.message : 'SNOWLUMA_START_FAILED';
  console.error(JSON.stringify({ state: 'startup_failed', reason }));
  await close(); process.exitCode = 1;
}
