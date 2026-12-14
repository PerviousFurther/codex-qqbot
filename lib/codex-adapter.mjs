import { AgentRouter } from './agent-router.mjs';
import { CodexDriver } from './codex-driver.mjs';

export class CodexAdapter extends AgentRouter {
  constructor({ dataDir = '.state', codexHome = '.auth/codex', maxSessions = 2, command = 'codex' } = {}) {
    const codex = new CodexDriver({ dataDir, codexHome, command });
    super({ drivers: [codex], defaultProvider: codex.provider, maxSessions });
    this.dataDir = codex.dataDir;
    this.codexHome = codex.codexHome;
    this.command = codex.command;
  }
}
