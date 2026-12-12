/* Online-only transport; the local game stays unchanged. */
(() => {
  const base = new URL('.', location.href), nativeFetch = globalThis.fetch.bind(globalThis);
  const IDLE_MS = 30000, IMAGE_MS = 45000, ATTEMPTS = 3, MAX_ASSET_BYTES = 32 * 1024 * 1024;
  const lifetime = new AbortController();
  let transportManifest, prepared;
  function emit(name, detail) { if (window.dispatchEvent) window.dispatchEvent(new CustomEvent(name, { detail })); }
  function stage(name, resource, attempt = 1) { emit('amaurot:load-stage', { stage: name, resource, attempt }); }
  function abortError() { return new DOMException('加载已取消', 'AbortError'); }
  function failure(phase, url, message, retryable = false) {
    const file = new URL(url, base).pathname.split('/').pop();
    return Object.assign(new Error(`${phase}失败：${message}（${file}）`), { stage: phase, resource: String(url), retryable });
  }
  // Stop an individual caller without aborting metadata shared with other callers.
  function cancellable(promise, signals) {
    return new Promise((resolve, reject) => {
      const cleanup = () => signals.forEach(signal => signal.removeEventListener('abort', abort));
      const abort = () => { cleanup(); reject(abortError()); };
      if (signals.some(signal => signal.aborted)) { promise.catch(() => {}); abort(); return; }
      signals.forEach(signal => signal.addEventListener('abort', abort, { once: true }));
      promise.then(value => { cleanup(); resolve(value); }, error => { cleanup(); reject(error); });
    });
  }
  async function wait(ms, signals) {
    let timer;
    try { await cancellable(new Promise(resolve => { timer = setTimeout(resolve, ms); }), signals); }
    finally { clearTimeout(timer); }
  }
  function phaseFor(url) {
    const path = new URL(url, base).pathname;
    if (path.endsWith('compressed-assets.json')) return '压缩资源清单下载';
    if (path.endsWith('asset-map-fast.json')) return '快速贴图清单下载';
    if (path.endsWith('asset-map.json')) return '原始贴图清单下载';
    if (path.endsWith('web-assets.json')) return '地图资源清单下载';
    if (path.includes('.fbx')) return '地图下载';
    if (path.includes('/characters/') || path.includes('/rituals/')) return '角色资源下载';
    return '资源下载';
  }
  async function attempt(request, { phase, compressed, signal, expectedBytes, write }) {
    const controller = new AbortController(), signals = [lifetime.signal, request.signal, signal].filter(Boolean);
    let timer, reader, timeoutError, total = 0, rejectInterrupted, completed = false;
    const chunks = write ? null : [];
    const interrupted = new Promise((resolve, reject) => { rejectInterrupted = reject; });
    const abort = () => { const error = abortError(); rejectInterrupted(error); controller.abort(error); };
    const reset = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        timeoutError = failure(phase, request.url, '网络连续 30 秒没有进度，请检查网络后重试', true);
        rejectInterrupted(timeoutError); controller.abort(timeoutError);
      }, IDLE_MS);
    };
    if (signals.some(item => item.aborted)) throw abortError();
    signals.forEach(item => item.addEventListener('abort', abort, { once: true }));
    try {
      reset();
      const response = await Promise.race([nativeFetch(new Request(request, { signal: controller.signal })), interrupted]);
      if (!response.ok) {
        response.body?.cancel().catch(() => {});
        if (response.status === 408 || response.status === 429 || response.status >= 500) throw failure(phase, request.url, '服务器返回 HTTP ' + response.status, true);
        return { response: new Response(null, { status: response.status, statusText: response.statusText, headers: response.headers }), chunks: null };
      }
      let body = response.body;
      if (!body) {
        const bytes = await Promise.race([response.arrayBuffer(), interrupted]);
        if (bytes.byteLength > MAX_ASSET_BYTES) throw failure(phase, request.url, '资源超出大小限制');
        body = new Blob([bytes]).stream(); reset();
      }
      if (compressed) {
        if (typeof DecompressionStream === 'undefined') throw failure(phase, request.url, '请使用支持资源解压的新版 Edge 或 Chrome 浏览器');
        body = body.pipeThrough(new DecompressionStream('gzip'));
      }
      reader = body.getReader();
      while (true) {
        const { value, done } = await Promise.race([reader.read(), interrupted]);
        if (done) break;
        reset(); total += value.byteLength;
        if (total > (expectedBytes ?? MAX_ASSET_BYTES)) throw failure(phase, request.url, '数据长度超出预期');
        if (write) write(value, total - value.byteLength);
        else chunks.push(value);
      }
      if (expectedBytes != null && total !== expectedBytes) throw failure(phase, request.url, '数据下载不完整，请重试', true);
      completed = true;
      return { response, chunks, bytes: total };
    } catch (error) {
      if (signals.some(item => item.aborted)) throw abortError();
      if (timeoutError) throw timeoutError;
      if (error.stage || error.name === 'AbortError') throw error;
      throw failure(phase, request.url, error.message || '下载或解压中断', true);
    } finally {
      clearTimeout(timer); signals.forEach(item => item.removeEventListener('abort', abort));
      if (!completed) { if (reader) reader.cancel().catch(() => {}); controller.abort(); }
      else reader?.releaseLock?.();
    }
  }
  async function download(request, options = {}) {
    const phase = options.phase || phaseFor(request.url);
    for (let index = 1; index <= ATTEMPTS; index++) {
      stage(phase, request.url, index);
      try { return await attempt(request, { ...options, phase }); }
      catch (error) {
        if (!error.retryable || index === ATTEMPTS) throw error;
        await wait(500 * index, [lifetime.signal, request.signal, options.signal].filter(Boolean));
      }
    }
  }
  function responseFrom(result, compressed, url) {
    if (!result.response.ok) return result.response;
    const headers = new Headers(result.response.headers);
    headers.delete('Content-Length'); headers.delete('Content-Encoding');
    if (compressed) headers.set('Content-Type', new URL(url, base).pathname.endsWith('.json') ? 'application/json' : 'application/octet-stream');
    const body = [204, 205].includes(result.response.status) ? null : new Blob(result.chunks);
    return new Response(body, { status: result.response.status, statusText: result.response.statusText, headers });
  }
  function transport() {
    if (!transportManifest) {
      const url = new URL('compressed-assets.json', base);
      transportManifest = download(new Request(url), { phase: '压缩资源清单下载' }).then(result => {
        if (!result.response.ok) throw failure('压缩资源清单下载', url, 'HTTP ' + result.response.status);
        return responseFrom(result, false, url).json();
      }).catch(error => { transportManifest = null; throw error; });
    }
    return transportManifest;
  }
  async function resolveRequest(input, init, signal) {
    const url = new URL(input instanceof Request ? input.url : input, base);
    const method = init?.method || (input instanceof Request ? input.method : 'GET');
    if (method.toUpperCase() !== 'GET' || url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) return null;
    const request = new Request(input instanceof Request ? input : url, init);
    const mapping = await cancellable(transport(), [lifetime.signal, request.signal, signal].filter(Boolean));
    const target = mapping[decodeURIComponent(url.pathname.slice(base.pathname.length))];
    return { request: target ? new Request(new URL(target, base), request) : request, compressed: !!target };
  }
  globalThis.fetch = async function (input, init) {
    const resolved = await resolveRequest(input, init);
    if (!resolved) return nativeFetch(input, init);
    const originalURL = input instanceof Request ? input.url : input;
    return responseFrom(await download(resolved.request, { compressed: resolved.compressed, phase: phaseFor(originalURL) }), resolved.compressed, originalURL);
  };
  function showError(error) {
    lifetime.abort();
    const loading = document.querySelector('#loading'), detail = document.querySelector('#detail'), retry = document.querySelector('#web-retry');
    if (loading) loading.hidden = false;
    if (detail) detail.textContent = '加载未完成：' + error.message + '\n请检查网络，然后点击重新加载。';
    if (retry) retry.hidden = false;
  }
  window.addEventListener('error', event => showError(new Error(event.message || '浏览器未能载入游戏')));
  window.addEventListener('pagehide', () => lifetime.abort());
  const retry = document.querySelector('#web-retry');
  if (retry) retry.onclick = () => location.reload();
  async function getJSON(name) {
    const response = await fetch(new URL(name, base));
    if (!response.ok) throw failure(phaseFor(name), name, 'HTTP ' + response.status);
    try { return await response.json(); }
    catch { throw failure(phaseFor(name), name, '清单格式不正确'); }
  }
  function prepare() {
    if (!prepared) {
      const textureMap = new URL(location.href).searchParams.get('textures') === 'original' ? 'asset-map.json' : 'asset-map-fast.json';
      prepared = Promise.all([getJSON(textureMap), getJSON('web-assets.json')]).then(([mapping, manifest]) => {
        THREE.DefaultLoadingManager.setURLModifier(url => {
          const resolved = new URL(url, base);
          if (resolved.origin !== base.origin || !resolved.pathname.startsWith(base.pathname)) return url;
          const relative = decodeURIComponent(resolved.pathname.slice(base.pathname.length));
          return mapping[relative] ? new URL(mapping[relative], base).href : url;
        });
        return manifest;
      }).catch(error => { prepared = null; throw error; });
    }
    return prepared;
  }
  async function loadScene(loader, url, onProgress, { signal } = {}) {
    const manifest = await cancellable(prepare(), [lifetime.signal, signal].filter(Boolean));
    const entry = manifest.fbx?.[url], sizes = entry?.partBytes;
    if (!entry || !Number.isSafeInteger(entry.bytes) || entry.bytes <= 0 || entry.bytes > 128 * 1024 * 1024 ||
        !Array.isArray(entry.parts) || !Array.isArray(sizes) || !sizes.length || sizes.length !== entry.parts.length ||
        sizes.some(size => !Number.isSafeInteger(size) || size <= 0 || size > MAX_ASSET_BYTES) || sizes.reduce((a, b) => a + b, 0) !== entry.bytes) {
      throw failure('地图资源清单校验', url, '地图分片或大小不匹配');
    }
    const output = new Uint8Array(entry.bytes), highWater = sizes.map(() => 0), offsets = [];
    let offset = 0;
    sizes.forEach(size => { offsets.push(offset); offset += size; });
    const group = new AbortController(), abort = () => group.abort();
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) group.abort();
    let next = 0, complete = 0, lastProgress = -1, firstError;
    const progress = () => {
      // A retried part overwrites its region. 100% requires all EOF length checks.
      const loaded = Math.min(highWater.reduce((a, b) => a + b, 0), complete === sizes.length ? entry.bytes : entry.bytes - 1);
      if (loaded > lastProgress) { lastProgress = loaded; onProgress?.({ loaded, total: entry.bytes }); }
    };
    const worker = async () => {
      try {
        while (next < entry.parts.length && !group.signal.aborted) {
          const index = next++;
          const resolved = await resolveRequest(new URL(entry.parts[index], base), undefined, group.signal);
          const result = await download(resolved.request, {
            phase: '地图下载', compressed: resolved.compressed, signal: group.signal, expectedBytes: sizes[index],
            write(bytes, position) {
              output.set(bytes, offsets[index] + position);
              highWater[index] = Math.max(highWater[index], position + bytes.byteLength); progress();
            },
          });
          if (!result.response.ok) throw failure('地图下载', entry.parts[index], 'HTTP ' + result.response.status);
          complete++; progress();
        }
      } catch (error) { firstError ||= error; group.abort(); throw error; }
    };
    try {
      await Promise.allSettled(Array.from({ length: Math.min(2, sizes.length) }, worker));
      if (firstError) throw firstError;
      if (group.signal.aborted || lifetime.signal.aborted) throw abortError();
      stage('地图解析', url);
      return loader.parse(output.buffer, url.slice(0, url.lastIndexOf('/') + 1));
    } finally { signal?.removeEventListener('abort', abort); }
  }
  // Bound native image requests while preserving TextureLoader and manager APIs.
  if (THREE.TextureLoader && THREE.Texture) THREE.TextureLoader.prototype.load = function (url, onLoad, onProgress, onError) {
    const texture = new THREE.Texture(), manager = this.manager, crossOrigin = this.crossOrigin;
    const resolved = manager.resolveURL((this.path || '') + (url || ''));
    let settled = false, current, timer, count = 0, cleanup = () => {};
    manager.itemStart(resolved);
    const finish = (error, image) => {
      if (settled) return;
      settled = true; clearTimeout(timer); cleanup(); lifetime.signal.removeEventListener('abort', cancel);
      try {
        if (error) {
          manager.itemError(resolved); emit('amaurot:asset-warning', { stage: '贴图下载', resource: resolved, message: error.message }); onError?.(error);
        } else {
          THREE.Cache?.add(resolved, image); texture.image = image; texture.needsUpdate = true; onLoad?.(texture);
        }
      } finally { manager.itemEnd(resolved); }
    };
    const cancel = () => { const image = current; current = null; finish(abortError()); image?.removeAttribute('src'); };
    const start = () => {
      if (settled) return;
      count++; current = document.createElementNS('http://www.w3.org/1999/xhtml', 'img');
      const image = current;
      const loaded = () => { if (current === image) finish(null, image); };
      const failed = () => {
        if (settled || current !== image) return;
        clearTimeout(timer); cleanup(); current = null; image.removeAttribute('src');
        if (count < 2 && !lifetime.signal.aborted) timer = setTimeout(start, 500);
        else finish(failure('贴图下载', resolved, '图片请求失败或超过 45 秒，请检查网络后重试'));
      };
      cleanup = () => { image.removeEventListener('load', loaded); image.removeEventListener('error', failed); };
      image.addEventListener('load', loaded); image.addEventListener('error', failed);
      if (!resolved.startsWith('data:') && crossOrigin !== undefined) image.crossOrigin = crossOrigin;
      timer = setTimeout(failed, IMAGE_MS); image.src = resolved;
    };
    lifetime.signal.addEventListener('abort', cancel, { once: true });
    if (lifetime.signal.aborted) cancel();
    else {
      const cached = THREE.Cache?.get(resolved);
      if (cached !== undefined) timer = setTimeout(() => finish(null, cached), 0);
      else start();
    }
    return texture;
  };
  window.WebRelease = { loadScene, showError, prepare, cancel: () => lifetime.abort() };
})();
