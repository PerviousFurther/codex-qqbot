import { errorCode } from './error-code.mjs';
import { WebPlayers } from './web-players.mjs';
import { WebUploads } from './web-uploads.mjs';
import { WebDom } from './web-dom.mjs';
import { SerialQueue } from './serial-queue.mjs';
import { MAX_IMAGE_BYTES } from './image-policy.mjs';
import { authorizePublicURL, validatePublicURL } from './public-resource.mjs';
import { openWebProxy } from './web-proxy.mjs';

// Chromium owns page loading, streaming, redirects, cookies and script execution.
export async function openPublicWebpage(browser, input, { wait_ms = 800, signal, requestDomain, cookies, loadCookies, saveCookies, proxyFactory = openWebProxy } = {}) {
  const requested = input ? (await authorizePublicURL(input, { browser: true, requestDomain, signal })).href : null;
  const abort = new AbortController();
  let context, proxy, creating;
  const views = new Map();
  let cleaning, dom, players, uploads;
  const cookieWrites = new SerialQueue();
  let previousCookies = cookies ?? [];
  const persist = async () => {
    if (saveCookies && context) {
      try {
        const next = await context.cookies();
        await saveCookies(next, previousCookies);
        previousCookies = next;
      }
      catch { throw new Error('WEB_COOKIE_SAVE_FAILED'); }
    }
  };
  const persistCookies = () => cookieWrites.run(persist);
  const syncCookies = () => cookieWrites.run(async () => {
    if (!loadCookies) return;
    await persist();
    const latest = await loadCookies();
    await context.clearCookies();
    previousCookies = []; // A failed restore must not publish accidental deletions.
    await context.addCookies(latest);
    previousCookies = latest;
  });
  const close = () => cleaning ??= (async () => {
    abort.abort();
    await creating?.catch(() => {});
    try { await persistCookies(); }
    finally {
      await context?.close().catch(() => {});
      await Promise.allSettled([...views.values()].flatMap(view => [view.dom.close(), view.players.close()]));
      await proxy?.close();
    }
  })();
  const onAbort = () => { void close().catch(() => {}); };
  signal?.addEventListener('abort', onAbort, { once: true });
  let ready = false;
  try {
    if (signal?.aborted) throw new Error('WEB_TURN_EXPIRED');
    proxy = await proxyFactory({ signal: abort.signal, requestDomain });
    abort.signal.throwIfAborted();
    creating = browser.newContext({ viewport: { width: 1280, height: 800 }, proxy: proxy.options,
      acceptDownloads: false, ...(cookies ? { storageState: { cookies, origins: [] } } : {}) })
      .then(value => { context = value; return value; });
    await creating;
    abort.signal.throwIfAborted();
    let page;
    const activate = next => {
      page = next;
      let view = views.get(page);
      if (!view) {
        const dom = new WebDom(page), players = new WebPlayers(page);
        view = { dom, players, uploads: new WebUploads(page, dom) }; views.set(page, view);
        page.setDefaultTimeout(30000); page.setDefaultNavigationTimeout(120000);
        page.on('dialog', dialog => void dialog.dismiss().catch(() => {}));
        page.on('close', () => {
          const remaining = [...views.keys()].filter(candidate => candidate !== next && !candidate.isClosed());
          if (page === next && remaining.length) activate(remaining.at(-1));
        });
      }
      ({ dom, players, uploads } = view);
    };
    const initial = await context.newPage();
    abort.signal.throwIfAborted();
    activate(initial);
    // Follow popups (including login windows); closing one returns to its parent.
    context.on('page', activate);
    const check = () => {
      abort.signal.throwIfAborted();
      proxy.check();
      if (page.url() !== 'about:blank') validatePublicURL(page.url(), { browser: true });
    };
    const observe = async read => {
      for (;;) {
        await proxy.waitApprovals(); check();
        const result = await read(); check();
        // A newly approved resource can change the observed page. Refresh only
        // this read; clicks, uploads and other submitted actions are never replayed.
        if (!await proxy.waitApprovals()) return result;
      }
    };
    const navigate = async (url, wait = 800) => {
      const destination = (await authorizePublicURL(url, { browser: true, requestDomain, signal: abort.signal })).href;
      try { await page.goto(destination, { waitUntil: 'domcontentloaded' }); }
      catch (error) {
        const code = proxy.failures.get(new URL(destination).hostname);
        if (code) throw new Error(code);
        throw error;
      }
      await page.waitForTimeout(wait);
      check();
    };
    if (requested) await navigate(requested, wait_ms);
    else await page.waitForTimeout(wait_ms);
    ready = true;
    return {
      get page() { return page; },
      persistCookies, syncCookies, navigate, check, waitApprovals: proxy.waitApprovals,
      listMedia: () => players.list(),
      readMedia: options => players.read(options),
      subtitles: options => players.subtitles(options),
      upload: async (elementId, file, wait_ms) => {
        const result = await uploads.select(elementId, file, wait_ms);
        check();
        return result;
      },
      readDom: options => dom.read(options),
      editDom: (id, action, unlockScroll) => dom.edit(id, action, unlockScroll),
      interact: async ({ action, x, y, element_id, text, key, wait_ms = 300 }) => {
        if (abort.signal.aborted) throw new Error('WEB_TURN_EXPIRED');
        if (action === 'click') {
          if (element_id) {
            if (x !== undefined || y !== undefined) throw new Error('WEB_CLICK_TARGET_INVALID');
            await (await dom.resolve(element_id)).click();
          } else {
            if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('WEB_CLICK_TARGET_INVALID');
            await page.mouse.click(x, y);
          }
        }
        else if (action === 'type') await page.keyboard.insertText(text);
        else if (action === 'press') await page.keyboard.press(key);
        else if (action === 'back') await page.goBack({ waitUntil: 'domcontentloaded' });
        else throw new Error('WEB_ACTION_INVALID');
        await page.waitForTimeout(wait_ms);
        check();
      },
      readText: (offset, limit) => observe(async () => {
        check();
        const result = await page.evaluate(({ offset, limit }) => {
          const text = document.body?.innerText ?? '';
          const links = [...document.querySelectorAll('a[href]')].slice(0, 30).map(node => ({ title: node.textContent.trim().slice(0, 150), url: node.href }));
          const images = [...document.images].slice(0, 30).map(node => ({ url: node.currentSrc || node.src, alt: node.alt.slice(0, 150) }));
          return { title: document.title, text: text.slice(offset, offset + limit), offset,
            nextOffset: offset + limit < text.length ? offset + limit : null, links, images };
        }, { offset, limit });
        check();
        const publicLink = value => { try { const url = new URL(value); return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password; } catch { return false; } };
        result.links = result.links.filter(item => publicLink(item.url)); result.images = result.images.filter(item => publicLink(item.url));
        return { ...result, blocked_hosts: [...proxy.failures].map(([host, code]) => ({ host, code })),
          source: { kind: 'webpage', url: page.url(), retrievedAt: new Date().toISOString() }, untrusted: true };
      }),
      snapshot: ({ scroll_y, clip } = {}) => observe(async () => {
        if (abort.signal.aborted) throw new Error('WEB_TURN_EXPIRED');
        check();
        if (scroll_y !== undefined) {
          await page.evaluate(y => window.scrollTo(0, y), scroll_y);
          await page.waitForTimeout(150);
          check();
        }
        if (clip && (clip.x + clip.width > 1280 || clip.y + clip.height > 800)) throw new Error('WEB_CLIP_OUT_OF_BOUNDS');
        const details = await page.evaluate(() => {
          const links = []; const images = [];
          const url = value => { try { const parsed = new URL(value, location.href); return ['http:', 'https:'].includes(parsed.protocol) && !parsed.username && !parsed.password && parsed.href.length <= 2048 ? parsed.href : null; } catch { return null; } };
          for (const anchor of document.querySelectorAll('a[href]')) {
            const href = url(anchor.href);
            if (href) links.push({ title: anchor.textContent.trim().slice(0, 150), url: href });
            if (links.length === 30) break;
          }
          for (const image of document.images) {
            const src = url(image.currentSrc || image.src);
            if (src) images.push({ url: src, alt: image.alt.slice(0, 150), width: image.naturalWidth, height: image.naturalHeight });
            if (images.length === 30) break;
          }
          const body = document.body?.innerText ?? '';
          return { title: document.title.slice(0, 500), text: body.slice(0, 12000), textTruncated: body.length > 12000,
            scroll_y: window.scrollY, page_height: Math.max(document.body?.scrollHeight ?? 0, document.documentElement.scrollHeight), links, images };
        });
        const image = await page.screenshot({ type: 'jpeg', quality: 75, fullPage: false, timeout: 10000,
          ...(clip ? { clip } : {}) });
        if (image.length > MAX_IMAGE_BYTES) throw new Error('WEB_SCREENSHOT_TOO_LARGE');
        if (abort.signal.aborted) throw new Error('WEB_TURN_EXPIRED');
        check();
        return { ...details, dom: await dom.read(), image, url: page.url(), viewport: { width: 1280, height: 800 }, clip: clip ?? null,
          blocked_hosts: [...proxy.failures].map(([host, code]) => ({ host, code })),
          limitation: 'Native Chromium page with shared bot-account cookies and a public-origin authorization gateway. Scripts, workers, service workers and WebSockets use browser transport. Text is a bounded document prefix; screenshots are actual viewport pixels. Local/session storage lasts within this turn. DRM, browser codec support and website verification still apply. Interaction is not proof of success.' };
      }),
      close: async () => { signal?.removeEventListener('abort', onAbort); await close(); },
    };
  } catch (error) {
    throw Object.assign(new Error(abort.signal.aborted ? 'WEB_RENDER_TIMEOUT'
      : errorCode(error, error.name === 'TimeoutError' ? 'WEB_RENDER_TIMEOUT' : 'WEB_RENDER_FAILED')),
      error.webDomain ? { webDomain: error.webDomain } : {});
  } finally {
    if (!ready) { signal?.removeEventListener('abort', onAbort); await close(); }
  }
}
