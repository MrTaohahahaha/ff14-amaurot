/* Online-only asset transport; the local game stays unchanged. */
(() => {
  const base = new URL('.', location.href);
  const nativeFetch = globalThis.fetch.bind(globalThis);
  let transportManifest;
  function transport() {
    if (!transportManifest) transportManifest = nativeFetch(new URL('compressed-assets.json', base)).then(response => {
      if (!response.ok) throw new Error('压缩资源清单下载失败（' + response.status + '）');
      return response.json();
    });
    return transportManifest;
  }
  globalThis.fetch = async function (input, init) {
    const url = new URL(input instanceof Request ? input.url : input, base);
    const method = init?.method || (input instanceof Request ? input.method : 'GET');
    if (method !== 'GET' || url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) return nativeFetch(input, init);
    const mapping = await transport();
    const relative = decodeURIComponent(url.pathname.slice(base.pathname.length));
    if (!mapping[relative]) return nativeFetch(input, init);
    if (typeof DecompressionStream === 'undefined') throw new Error('请使用支持资源解压的新版 Edge 或 Chrome 浏览器');
    const target = new URL(mapping[relative], base);
    const response = await nativeFetch(input instanceof Request ? new Request(target, input) : target, init);
    if (!response.ok) return response;
    const headers = new Headers(response.headers);
    headers.delete('Content-Length'); headers.delete('Content-Encoding');
    headers.set('Content-Type', relative.endsWith('.json') ? 'application/json' : 'application/octet-stream');
    const body = response.body || new Blob([await response.arrayBuffer()]).stream();
    return new Response(body.pipeThrough(new DecompressionStream('gzip')), { status: response.status, headers });
  };
  let prepared;
  function showError(error) {
    document.querySelector('#loading').hidden = false;
    document.querySelector('#detail').textContent = '加载未完成：' + error.message + '\n请检查网络，然后点击重新加载。';
    document.querySelector('#web-retry').hidden = false;
  }
  window.addEventListener('error', event => showError(new Error(event.message || '浏览器未能载入游戏')));
  document.querySelector('#web-retry').onclick = () => location.reload();
  async function getJSON(name) {
    const response = await fetch(new URL(name, base));
    if (!response.ok) throw new Error('资源清单下载失败（' + response.status + '）');
    return response.json();
  }
  function prepare() {
    if (!prepared) prepared = Promise.all([getJSON('asset-map.json'), getJSON('web-assets.json')]).then(([mapping, manifest]) => {
      THREE.DefaultLoadingManager.setURLModifier(url => {
        const resolved = new URL(url, base);
        if (resolved.origin !== base.origin || !resolved.pathname.startsWith(base.pathname)) return url;
        const relative = decodeURIComponent(resolved.pathname.slice(base.pathname.length));
        return mapping[relative] ? new URL(mapping[relative], base).href : url;
      });
      return manifest;
    });
    return prepared;
  }
  async function loadScene(loader, url, onProgress) {
    const manifest = await prepare();
    const entry = manifest.fbx?.[url];
    if (!entry) throw new Error('地图资源清单不匹配');
    const output = new Uint8Array(entry.bytes);
    let loaded = 0;
    const sizes = entry.partBytes;
    let offset = 0;
    // Sequential streaming bounds peak memory and updates progress throughout download.
    for (let index = 0; index < entry.parts.length; index++) {
      const response = await fetch(new URL(entry.parts[index], base));
      if (!response.ok) throw new Error('地图下载失败（' + response.status + '）');
      const start = offset;
      if (response.body?.getReader) {
        const reader = response.body.getReader();
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          if (offset + value.byteLength > output.length) throw new Error('地图数据长度异常');
          output.set(value, offset); offset += value.byteLength; loaded += value.byteLength;
          onProgress?.({ loaded, total: entry.bytes });
        }
      } else {
        const bytes = new Uint8Array(await response.arrayBuffer());
        if (offset + bytes.length > output.length) throw new Error('地图数据长度异常');
        output.set(bytes, offset); offset += bytes.length; loaded += bytes.length;
        onProgress?.({ loaded, total: entry.bytes });
      }
      if (sizes && offset - start !== sizes[index]) throw new Error('地图下载不完整，请重试');
    }
    if (offset !== output.length) throw new Error('地图下载不完整，请重试');
    return loader.parse(output.buffer, url.slice(0, url.lastIndexOf('/') + 1));
  }
  window.WebRelease = { loadScene, showError };
})();
