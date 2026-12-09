/* Turn any user PNG into a clean, tightly-cropped character asset.
   Runs entirely locally on a canvas — no processing per frame, once per upload.

   Why this matters: a PNG exported from a design tool often carries a large
   transparent margin. Without trimming it, the character appears to float in
   the wrong place, the contact shadow lands in mid-air, and rotation pivots
   around empty space. */
window.P = window.P || {};

P.alphaBounds = (function () {

  const ALPHA_THRESHOLD = 8;     // treat near-invisible pixels as empty
  const SCAN_MAX = 2000;         // never scan a bitmap larger than this
  const OUTPUT_MAX = 900;        // plenty for a 220pt pet on a 2x display

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('That file could not be read as an image.'));
      img.src = src;
    });
  }

  function readFile(file) {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(fr.result);
      fr.onerror = () => reject(new Error('Could not read the file.'));
      fr.readAsDataURL(file);
    });
  }

  /** Find the bounding box of visible pixels. Coarse pass then refine, so an
      8000px image costs a fraction of a full per-pixel sweep. */
  function findBounds(data, w, h) {
    let minX = w, minY = h, maxX = -1, maxY = -1;
    const step = Math.max(1, Math.floor(Math.min(w, h) / 400));

    for (let y = 0; y < h; y += step) {
      const row = y * w * 4;
      for (let x = 0; x < w; x += step) {
        if (data[row + x * 4 + 3] > ALPHA_THRESHOLD) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < 0) return null;   // nothing visible at all

    // Refine each edge with a dense scan of the band the coarse pass bracketed.
    const pad = step + 1;
    const l = Math.max(0, minX - pad), r = Math.min(w - 1, maxX + pad);
    const t = Math.max(0, minY - pad), b = Math.min(h - 1, maxY + pad);

    minX = w; minY = h; maxX = -1; maxY = -1;
    for (let y = t; y <= b; y++) {
      const row = y * w * 4;
      for (let x = l; x <= r; x++) {
        if (data[row + x * 4 + 3] > ALPHA_THRESHOLD) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    // Edges outside the refined band still count from the coarse pass.
    for (let y = 0; y < h; y += 1) {
      const row = y * w * 4;
      if (data[row + 3] > ALPHA_THRESHOLD) { minX = 0; if (y < minY) minY = y; if (y > maxY) maxY = y; }
      if (data[row + (w - 1) * 4 + 3] > ALPHA_THRESHOLD) { maxX = w - 1; if (y < minY) minY = y; if (y > maxY) maxY = y; }
    }
    if (maxX < 0) return null;
    return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
  }

  /**
   * @param {File|string} input  a File from the picker/drop, or a data URL
   * @returns {Promise<{dataURL:string,width:number,height:number,aspect:number,
   *                    trimmed:boolean,original:{w:number,h:number},warning?:string}>}
   */
  async function process(input) {
    const src = typeof input === 'string' ? input : await readFile(input);
    const img = await loadImage(src);

    const ow = img.naturalWidth, oh = img.naturalHeight;
    if (!ow || !oh) throw new Error('That image has no pixels.');

    let warning;

    // Work at a sane resolution regardless of what was dropped on us.
    let scale = 1;
    if (Math.max(ow, oh) > SCAN_MAX) {
      scale = SCAN_MAX / Math.max(ow, oh);
      warning = 'Large image — scaled down so the pet stays light.';
    }
    const ww = Math.max(1, Math.round(ow * scale));
    const wh = Math.max(1, Math.round(oh * scale));

    const c = document.createElement('canvas');
    c.width = ww; c.height = wh;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, ww, wh);

    let bounds, trimmed = true;
    try {
      const { data } = ctx.getImageData(0, 0, ww, wh);
      bounds = findBounds(data, ww, wh);
    } catch (e) {
      bounds = null;   // tainted canvas shouldn't happen locally, but degrade safely
    }
    if (!bounds) {
      // Either fully transparent or unreadable — keep the whole frame.
      bounds = { x: 0, y: 0, w: ww, h: wh };
      trimmed = false;
      warning = warning || 'No visible pixels found — using the whole image.';
    }

    // One extra pixel of breathing room stops edge antialiasing being clipped.
    bounds.x = Math.max(0, bounds.x - 1);
    bounds.y = Math.max(0, bounds.y - 1);
    bounds.w = Math.min(ww - bounds.x, bounds.w + 2);
    bounds.h = Math.min(wh - bounds.y, bounds.h + 2);

    // Final output size, aspect ratio strictly preserved.
    let outW = bounds.w, outH = bounds.h;
    if (Math.max(outW, outH) > OUTPUT_MAX) {
      const s = OUTPUT_MAX / Math.max(outW, outH);
      outW = Math.max(1, Math.round(outW * s));
      outH = Math.max(1, Math.round(outH * s));
    }

    const out = document.createElement('canvas');
    out.width = outW; out.height = outH;
    const octx = out.getContext('2d');
    octx.imageSmoothingEnabled = true;
    octx.imageSmoothingQuality = 'high';
    octx.drawImage(c, bounds.x, bounds.y, bounds.w, bounds.h, 0, 0, outW, outH);

    return {
      dataURL: out.toDataURL('image/png'),
      width: outW,
      height: outH,
      aspect: outW / outH,
      trimmed,
      original: { w: ow, h: oh },
      warning
    };
  }

  // findBounds is exported so the trimming logic can be tested directly
  // against known-good pixel data without a live canvas.
  return { process, loadImage, readFile, findBounds };
})();
