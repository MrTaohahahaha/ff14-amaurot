/* Original client Snap emote sound. Loading bytes never creates an audio context. */
(() => {
  'use strict';
  const file = 'assets/audio/finger-snap.wav';
  const source = 'sound/vfx/etc/SE_VFX_Etc_Emot_FingerSnap.scd';
  const contexts = new WeakMap();
  let task = null, raw = null, loadError = null;
  function preload() {
    if (!task) {
      task = fetch(file).then(response => {
        if (!response.ok) throw Error('原版响指音效加载失败：HTTP ' + response.status);
        return response.arrayBuffer();
      }).then(bytes => {
        const view = new DataView(bytes);
        if (bytes.byteLength < 44 || view.getUint32(0, false) !== 0x52494646 || view.getUint32(8, false) !== 0x57415645) throw Error('原版响指音效不是有效 WAV');
        raw = bytes; loadError = null; return raw;
      }).catch(error => { loadError = error.message; task = null; throw error; });
    }
    return task;
  }
  function prepare(context) {
    if (!context) return Promise.resolve(null);
    let item = contexts.get(context);
    if (!item) {
      item = { buffer: null, error: null, promise: null };
      item.promise = preload().then(bytes => context.decodeAudioData(bytes.slice(0))).then(buffer => {
        if (!buffer || buffer.duration <= 0) throw Error('原版响指音效解码失败');
        item.buffer = buffer; return buffer;
      }).catch(error => { item.error = error.message; throw error; });
      contexts.set(context, item);
    }
    return item.promise;
  }
  window.NativeFingerSnap = {
    file, source, preload, prepare,
    getBuffer: context => contexts.get(context)?.buffer || null,
    getLoadError: context => contexts.get(context)?.error || loadError,
    release(context) { if (context) contexts.delete(context); },
    diagnostics(context) {
      const item = contexts.get(context), buffer = item?.buffer;
      return { file, source, preloaded: !!raw, bytes: raw?.byteLength || 0, decoded: !!buffer, error: item?.error || loadError,
        duration: buffer?.duration || null, sampleRate: buffer?.sampleRate || null, channels: buffer?.numberOfChannels || null };
    }
  };
  // Fetch is safe before user activation; decoding waits for an existing context.
  preload().catch(() => {});
})();
