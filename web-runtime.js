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
      loadTexturePreviews();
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
  // Images share a small queue. Queued time is never counted as network time.
  // A missing texture is recoverable, including CharacterRuntime.loadAsync:
  // resolve it once with a matching miniature and later update the same Texture.
  const IMAGE_CONCURRENCY = 6, textureJobs = new Map(), foregroundImages = [], backgroundImages = [];
  let activeImages = 0, activeBackground = 0, recoveredImages = 0, previewsTask, previewMap = {};
  function relativeAsset(url) {
    const resolved = new URL(url, base);
    return resolved.origin === base.origin && resolved.pathname.startsWith(base.pathname)
      ? decodeURIComponent(resolved.pathname.slice(base.pathname.length)) : null;
  }
  function loadTexturePreviews() {
    if (!previewsTask) {
      const controller = new AbortController(), abort = () => controller.abort();
      lifetime.signal.addEventListener('abort', abort, { once: true });
      const timer = setTimeout(abort, 15000);
      if (lifetime.signal.aborted) abort();
      // Optional and deliberately outside prepare's critical path. A broken
      // preview bundle must never become another reason the city cannot start.
      previewsTask = nativeFetch(new URL('texture-fallbacks.json', base), { signal: controller.signal })
        .then(response => response.ok ? response.json() : null)
        .then(data => { if (data?.version === 1 && data.images && typeof data.images === 'object') previewMap = data.images; return previewMap; })
        .catch(() => previewMap).finally(() => { clearTimeout(timer); lifetime.signal.removeEventListener('abort', abort); });
    }
    return previewsTask;
  }
  function textureDiagnostics() {
    const jobs = [...textureJobs.values()];
    return { concurrency: IMAGE_CONCURRENCY, active: activeImages, pending: jobs.filter(job => !job.delivered).length,
      degraded: jobs.filter(job => job.degraded).length, recovered: recoveredImages,
      failed: jobs.filter(job => job.state === 'failed').length,
      items: jobs.map(job => ({ url: job.url, state: job.state, attempts: job.attempts, backgroundAttempts: job.backgroundAttempts, preview: job.previewKind || null })) };
  }
  function textureStatus() { emit('amaurot:texture-status', textureDiagnostics()); }
  function callbackError(error) { setTimeout(() => { throw error; }, 0); }
  function assignTextureImage(subscriber, image) {
    const texture = subscriber.texture, previous = texture.image;
    const width = value => value?.naturalWidth || value?.width || 0;
    const height = value => value?.naturalHeight || value?.height || 0;
    if (previous && image && (width(previous) !== width(image) || height(previous) !== height(image))) {
      // Three r160/WebGL2 uses immutable texStorage2D. needsUpdate alone sends
      // texSubImage2D into that old allocation and cannot grow 2/16px to the
      // full image. Release the GPU allocation, preserving Texture identity,
      // its material settings and the in-flight image job. Our dispose listener
      // is for an owner's real disposal, not this internal storage refresh.
      if (subscriber.dispose) texture.removeEventListener?.('dispose', subscriber.dispose);
      try { texture.dispose?.(); }
      finally { if (subscriber.dispose) texture.addEventListener?.('dispose', subscriber.dispose); }
    }
    texture.image = image; texture.needsUpdate = true;
  }
  function deliverTexture(subscriber, image, error) {
    if (subscriber.ended) return;
    subscriber.ended = true;
    try {
      if (error) subscriber.onError?.(error);
      else { assignTextureImage(subscriber, image); subscriber.onLoad?.(subscriber.texture); }
    } catch (error) { callbackError(error); }
    finally { subscriber.manager.itemEnd(subscriber.url); }
  }
  function neutralPreview(job) {
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 2;
    const context = canvas.getContext('2d');
    // Black is neutral for additive window/light masks; opaque middle gray is
    // a readable last resort for diffuse maps if even the miniature is absent.
    context.fillStyle = /\/lighting\//.test(job.originalURL) ? '#000000' : '#aaa79f';
    context.fillRect(0, 0, 2, 2); job.previewKind = 'neutral'; return canvas;
  }
  async function texturePreview(job) {
    await loadTexturePreviews();
    if (job.cancelled || lifetime.signal.aborted) return null;
    const value = previewMap[relativeAsset(job.originalURL)] || previewMap[relativeAsset(job.url)];
    if (typeof value !== 'string' || !value.startsWith('data:image/png;base64,') || value.length > 20000) return neutralPreview(job);
    return new Promise(resolve => {
      const image = document.createElementNS('http://www.w3.org/1999/xhtml', 'img');
      let done = false;
      const finish = success => {
        if (done) return; done = true; clearTimeout(timer);
        image.removeEventListener('load', loaded); image.removeEventListener('error', failed);
        job.previewCancel = null;
        if (job.cancelled || lifetime.signal.aborted) { image.removeAttribute('src'); resolve(null); }
        else if (success) { job.previewKind = 'thumbnail'; resolve(image); }
        else { image.removeAttribute('src'); resolve(neutralPreview(job)); }
      };
      const loaded = () => finish(true), failed = () => finish(false), timer = setTimeout(failed, 3000);
      job.previewCancel = failed;
      image.addEventListener('load', loaded); image.addEventListener('error', failed); image.src = value;
    });
  }
  function prepareTexturePreview(job) {
    // FBX returns materials before its images finish loading. An empty Texture
    // samples transparent in the city shader, hiding floors and entire facades.
    // Give every queued texture a drawable image immediately, then preserve the
    // original color/alpha in the miniature while its real request is pending.
    // This is only a visual update: loadAsync and LoadingManager still wait for
    // the actual request or the explicit recoverable-failure delivery below.
    if (!job.previewImage) job.previewImage = neutralPreview(job);
    if (!job.previewTask) job.previewTask = texturePreview(job).then(image => {
      if (!image || job.cancelled || lifetime.signal.aborted) return null;
      job.previewImage = image;
      for (const subscriber of job.subscribers) {
        assignTextureImage(subscriber, image);
      }
      return image;
    });
    return job.previewTask;
  }
  function releaseJob(job) {
    clearTimeout(job.retryTimer); job.retryTimer = null; job.cancelled = true;
    job.previewCancel?.(); job.stopImage?.(); textureJobs.delete(job.url);
    for (const subscriber of job.subscribers) subscriber.texture.removeEventListener?.('dispose', subscriber.dispose);
    job.subscribers.clear();
  }
  function completeImage(job, image) {
    if (job.cancelled || lifetime.signal.aborted) return;
    THREE.Cache?.add(job.url, image);
    if (job.degraded) recoveredImages++;
    for (const subscriber of job.subscribers) {
      if (!subscriber.ended) deliverTexture(subscriber, image);
      else assignTextureImage(subscriber, image);
    }
    releaseJob(job); textureStatus();
  }
  function queueImage(job, background = false, manual = false) {
    if (job.cancelled || lifetime.signal.aborted || job.queued || job.inFlight) return false;
    job.queued = true; job.background = background; job.manual = manual; job.state = background ? 'retry-queued' : 'queued';
    (background ? backgroundImages : foregroundImages).push(job); textureStatus(); pumpImages(); return true;
  }
  function delayedImage(job, delay) {
    job.state = 'waiting-retry'; job.retryTimer = setTimeout(() => { job.retryTimer = null; queueImage(job, true); }, delay);
  }
  function imageFailed(job) {
    if (job.cancelled || lifetime.signal.aborted) return;
    if (!job.delivered) {
      job.degraded = true; job.state = 'preparing-preview'; textureStatus();
      prepareTexturePreview(job).then(image => {
        if (!image || job.cancelled || lifetime.signal.aborted) return;
        job.previewImage = image; job.delivered = true;
        for (const subscriber of job.subscribers) deliverTexture(subscriber, image);
        // No manager.itemError or onError here: missing images are degraded
        // visuals, not a fatal model/scene failure. Report a separate status.
        emit('amaurot:asset-warning', { stage: '贴图下载', resource: job.url, recoverable: true, message: '暂用低清贴图，正在后台补载' });
        delayedImage(job, 5000); textureStatus();
      });
    } else {
      if (!job.manual && job.backgroundAttempts < 2) delayedImage(job, 15000);
      else job.state = 'failed';
      textureStatus();
    }
  }
  function startImage(job) {
    job.queued = false; job.inFlight = true; job.state = job.background ? 'retrying' : 'loading';
    activeImages++; if (job.background) { activeBackground++; if (!job.manual) job.backgroundAttempts++; }
    job.attempts++;
    const image = document.createElementNS('http://www.w3.org/1999/xhtml', 'img');
    let settled = false;
    const stop = removeSource => {
      if (settled) return false; settled = true; clearTimeout(timer);
      image.removeEventListener('load', loaded); image.removeEventListener('error', failed);
      job.inFlight = false; job.stopImage = null; activeImages--; if (job.background) activeBackground--;
      if (removeSource) image.removeAttribute('src'); return true;
    };
    const loaded = () => { if (stop(false)) { completeImage(job, image); pumpImages(); } };
    const failed = () => { if (stop(true)) { imageFailed(job); pumpImages(); } };
    const timer = setTimeout(failed, IMAGE_MS);
    job.stopImage = () => stop(true);
    image.addEventListener('load', loaded); image.addEventListener('error', failed);
    if (!job.url.startsWith('data:') && job.crossOrigin !== undefined) image.crossOrigin = job.crossOrigin;
    image.src = job.url; textureStatus();
  }
  function pumpImages() {
    if (lifetime.signal.aborted) return;
    // Character/ritual images unblock loadAsync, while FBX material images can
    // continue arriving after the city is playable. No per-frame queue work.
    foregroundImages.sort((a, b) => b.priority - a.priority);
    while (activeImages < IMAGE_CONCURRENCY) {
      let job = foregroundImages.shift();
      if (!job && activeBackground < 2) job = backgroundImages.shift();
      if (!job) break;
      if (job.cancelled || !job.queued) continue;
      startImage(job);
    }
  }
  function retryMissing() {
    let count = 0;
    for (const job of textureJobs.values()) if (job.delivered && job.degraded && !job.inFlight && !job.queued && !job.cancelled) {
      clearTimeout(job.retryTimer); job.retryTimer = null;
      if (queueImage(job, true, true)) count++;
    }
    return count;
  }
  lifetime.signal.addEventListener('abort', () => {
    for (const job of textureJobs.values()) {
      for (const subscriber of job.subscribers) deliverTexture(subscriber, null, abortError());
      releaseJob(job);
    }
    foregroundImages.length = backgroundImages.length = 0; textureStatus();
  });
  if (THREE.TextureLoader && THREE.Texture) THREE.TextureLoader.prototype.load = function (url, onLoad, onProgress, onError) {
    const texture = new THREE.Texture(), manager = this.manager;
    const originalURL = new URL((this.path || '') + (url || ''), base).href, resolved = manager.resolveURL((this.path || '') + (url || ''));
    const subscriber = { texture, manager, url: resolved, onLoad, onError, ended: false };
    manager.itemStart(resolved);
    if (lifetime.signal.aborted) { deliverTexture(subscriber, null, abortError()); return texture; }
    const cached = THREE.Cache?.get(resolved);
    if (cached !== undefined) { assignTextureImage(subscriber, cached); setTimeout(() => deliverTexture(subscriber, cached, lifetime.signal.aborted ? abortError() : null), 0); return texture; }
    let job = textureJobs.get(resolved);
    if (!job) {
      job = { url: resolved, originalURL, crossOrigin: this.crossOrigin, subscribers: new Set(), attempts: 0, backgroundAttempts: 0,
        priority: /\/characters\/|\/rituals\//.test(originalURL) ? 1 : 0, state: 'new', queued: false, inFlight: false, delivered: false, degraded: false, cancelled: false };
      textureJobs.set(resolved, job);
    }
    subscriber.dispose = () => {
      deliverTexture(subscriber, null, abortError()); job.subscribers.delete(subscriber);
      texture.removeEventListener?.('dispose', subscriber.dispose);
      if (!job.subscribers.size) { releaseJob(job); pumpImages(); textureStatus(); }
    };
    texture.addEventListener?.('dispose', subscriber.dispose); job.subscribers.add(subscriber);
    if (job.delivered) deliverTexture(subscriber, job.previewImage);
    else {
      prepareTexturePreview(job);assignTextureImage(subscriber, job.previewImage);
      if (job.state === 'new') queueImage(job);
    }
    return texture;
  };
  window.WebRelease = { loadScene, showError, prepare, cancel: () => lifetime.abort(),
    textures: { diagnostics: textureDiagnostics, retryMissing } };
})();
