import { errorCode } from './error-code.mjs';
import { chromium } from 'playwright';
import { SerialQueue } from './serial-queue.mjs';
import { WebOperationBudget } from './web-operation-budget.mjs';
import { authorizePublicURL, validatePublicURL } from './public-resource.mjs';
import { openPublicWebpage } from './web-renderer.mjs';
import { webMediaWaitMs } from './web-players.mjs';
import { WebCookies } from './web-cookies.mjs';

// One page and browser process per active turn; lifecycle cleanup interrupts work
// before awaiting its queue, so a blocked navigation cannot delay cancellation.
export class WebSession {
  constructor({ eventSocket, watch, requestDomain, store, launch = () => chromium.launch({ headless: true,
    args: ['--disable-quic', '--force-webrtc-ip-handling-policy=disable_non_proxied_udp'] }), open = openPublicWebpage }) {
    Object.assign(this, { eventSocket, watch, requestDomain, launch, open });
    this.queue = new SerialQueue();
    if (store) {
      const cookies = new WebCookies(store);
      this.loadCookies = () => cookies.load();
      this.saveCookies = (next, previous) => cookies.save(next, previous);
    }
  }
  async bind(turnId) {
    if (this.closed || !turnId || !this.eventSocket) throw new Error('WEB_TURN_REQUIRED');
    if (this.turn && this.turn.id !== turnId) throw new Error('WEB_TURN_MISMATCH');
    if (!this.turn) {
      const turn = { id: turnId, abort: new AbortController() };
      this.turn = turn;
      turn.subscription = this.watch(this.eventSocket, turnId, () => this.cleanup(turn));
    }
    const turn = this.turn;
    let subscription;
    try { subscription = await turn.subscription; }
    catch (error) {
      turn.abort.abort();
      if (this.turn === turn) this.turn = null;
      throw error;
    }
    await subscription.check(); subscription.assertActive();
    if (turn.abort.signal.aborted) throw new Error('WEB_TURN_EXPIRED');
    return { turn, subscription };
  }
  run(turnId, operation, activeMs = 30000) {
    return this.queue.run(async () => {
      const { turn, subscription } = await this.bind(turnId);
      const budget = new WebOperationBudget(activeMs, turn.abort.signal);
      turn.operationSignal = budget.signal;
      turn.requestDomain = this.requestDomain && ((host, signal) => budget.wait(() => this.requestDomain(host, turnId, signal)));
      const interrupt = () => { void turn.page?.close().catch(() => {}); };
      turn.operationSignal.addEventListener('abort', interrupt, { once: true });
      try {
        await turn.page?.syncCookies?.();
        const result = await operation(turn);
        await turn.page?.persistCookies?.();
        await subscription.check(); subscription.assertActive();
        if (turn.abort.signal.aborted) throw new Error('WEB_TURN_EXPIRED');
        if (budget.abort.signal.aborted) throw new Error('WEB_RENDER_TIMEOUT');
        return result;
      } catch (error) {
        // Stale references permit another observation of the same page.
        // Loading media returns normally; do not replay interactions.
        if (budget.abort.signal.aborted || turn.abort.signal.aborted || !['WEB_DOM_STALE', 'WEB_MEDIA_STALE'].includes(error.message)) {
          await turn.page?.close().catch(() => {}); turn.page = null;
        }
        if (budget.abort.signal.aborted) { await turn.browser?.close(); turn.browser = null; }
        throw Object.assign(new Error(budget.abort.signal.aborted ? (budget.signal.reason?.message === 'WEB_APPROVAL_TIMEOUT' ? 'WEB_APPROVAL_TIMEOUT' : 'WEB_RENDER_TIMEOUT')
          : errorCode(error, 'WEB_RENDER_FAILED')),
          error.message === 'WEB_DOMAIN_NOT_ALLOWED' && error.webDomain ? { webDomain: error.webDomain } : {});
      } finally {
        budget.close();
        turn.operationSignal.removeEventListener('abort', interrupt);
      }
    });
  }
  openPage(turnId, { url, wait_ms = 800 } = {}) {
    // Reject forbidden destinations before browser creation or page replacement.
    // Keep synchronous rejection for malformed/adult URLs; unknown hosts wait inside the turn.
    if (url) {
      try { validatePublicURL(url); }
      catch (error) { if (error.message !== 'WEB_DOMAIN_NOT_ALLOWED' || !this.requestDomain) throw error; }
    }
    return this.run(turnId, async turn => {
      const requested = url ? (await authorizePublicURL(url, { requestDomain: turn.requestDomain, signal: turn.operationSignal })).href : null;
      if (turn.page && (!requested || requested === turn.requested || requested === turn.page.page.url())) {
        return turn.page.snapshot();
      }
      await turn.page?.close(); turn.page = null;
      if (turn.browser && !turn.browser.isConnected()) { await turn.browser.close(); turn.browser = null; }
      turn.browser ??= await this.launch();
      if (turn.operationSignal.aborted) throw new Error('WEB_TURN_EXPIRED');
      turn.page = await this.open(turn.browser, requested, { wait_ms, signal: turn.operationSignal,
        cookies: await this.loadCookies?.(), loadCookies: this.loadCookies, saveCookies: this.saveCookies,
        requestDomain: (host, signal) => turn.requestDomain?.(host, signal) });
      turn.requested = requested;
      return turn.page.snapshot();
    });
  }
  snapshot(turnId, options = {}) {
    return this.run(turnId, async turn => {
      if (!turn.page) throw new Error('WEB_PAGE_NOT_OPEN');
      return turn.page.snapshot(options);
    });
  }
  interact(turnId, options) {
    return this.run(turnId, async turn => {
      if (!turn.page) throw new Error('WEB_PAGE_NOT_OPEN');
      await turn.page.interact(options);
      return turn.page.snapshot();
    });
  }
  readDom(turnId, options) {
    return this.run(turnId, async turn => {
      if (!turn.page) throw new Error('WEB_PAGE_NOT_OPEN');
      return turn.page.readDom(options);
    });
  }
  editDom(turnId, { element_id, action, unlock_scroll = false }) {
    return this.run(turnId, async turn => {
      if (!turn.page) throw new Error('WEB_PAGE_NOT_OPEN');
      await turn.page.editDom(element_id, action, unlock_scroll);
      return turn.page.snapshot();
    });
  }
  listMedia(turnId) {
    return this.run(turnId, async turn => {
      if (!turn.page) throw new Error('WEB_PAGE_NOT_OPEN');
      return turn.page.listMedia();
    });
  }
  readMedia(turnId, options) {
    const waitMs = webMediaWaitMs(options.wait_ms);
    return this.run(turnId, async turn => {
      if (!turn.page) throw new Error('WEB_PAGE_NOT_OPEN');
      return { ...await turn.page.readMedia({ ...options, wait_ms: waitMs }), url: turn.page.page.url() };
    }, Math.max(30000, waitMs + 15000));
  }
  subtitles(turnId, options) {
    return this.run(turnId, async turn => {
      if (!turn.page) throw new Error('WEB_PAGE_NOT_OPEN');
      return turn.page.subtitles(options);
    });
  }
  upload(turnId, { element_id, file_name, wait_ms }, files) {
    return this.run(turnId, async turn => {
      if (!turn.page) throw new Error('WEB_PAGE_NOT_OPEN');
      const file = await files.load(file_name);
      await file.assertAccess();
      const result = await turn.page.upload(element_id, file, wait_ms);
      return { ...await turn.page.snapshot(), upload: result };
    });
  }
  closePage(turnId) {
    return this.run(turnId, async turn => {
      try { await turn.page?.close(); }
      finally {
        turn.page = null;
        await turn.browser?.close(); turn.browser = null;
      }
      return { closed: true };
    });
  }
  cleanup(turn) {
    if (turn.cleaning) return turn.cleaning;
    turn.abort.abort();
    turn.cleaning = (async () => {
      try { await turn.page?.close(); }
      finally {
        // An in-flight launch/open may still be assigning resources.
        await this.queue.idle;
        try { await turn.page?.close(); }
        finally {
          await turn.browser?.close();
          if (this.turn === turn) this.turn = null;
        }
      }
    })();
    return turn.cleaning;
  }
  async close() {
    this.closed = true;
    const turn = this.turn;
    if (turn) {
      try { await this.cleanup(turn); }
      finally { await (await turn.subscription.catch(() => null))?.close(); }
    }
  }
}
