const DEFAULT_MAX_TOTAL_IMAGE_BYTES = 14 * 1024 * 1024; // Stay safely under Gmail 25 MB limit after base64 expansion
const FETCH_TIMEOUT_MS = 6000;

function inferImageExtensionAndMime(url, contentTypeHeader = '') {
  const ct = String(contentTypeHeader || '').split(';')[0].trim().toLowerCase();
  if (ct === 'image/png') return { ext: 'png', mime: 'image/png' };
  if (ct === 'image/webp') return { ext: 'webp', mime: 'image/webp' };
  if (ct === 'image/gif') return { ext: 'gif', mime: 'image/gif' };
  if (ct === 'image/jpeg' || ct === 'image/jpg') return { ext: 'jpg', mime: 'image/jpeg' };

  const cleanUrl = String(url || '').split('?')[0].toLowerCase();
  if (cleanUrl.endsWith('.png')) return { ext: 'png', mime: 'image/png' };
  if (cleanUrl.endsWith('.webp')) return { ext: 'webp', mime: 'image/webp' };
  if (cleanUrl.endsWith('.gif')) return { ext: 'gif', mime: 'image/gif' };
  return { ext: 'jpg', mime: 'image/jpeg' };
}

function decodeUnescapeHtmlAttr(url) {
  return String(url || '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .trim();
}

async function fetchImageBuffer(url, fetchFn = fetch) {
  const trimmed = decodeUnescapeHtmlAttr(url);
  const dataMatch = trimmed.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/i);
  if (dataMatch) {
    const mime = dataMatch[1].toLowerCase();
    const ext = mime.split('/')[1]?.replace('jpeg', 'jpg') || 'jpg';
    const content = Buffer.from(dataMatch[2], 'base64');
    return { content, mime, ext };
  }

  if (!/^https?:\/\//i.test(trimmed)) return null;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetchFn(trimmed, { signal: ctrl.signal });
    if (!res?.ok) return null;
    const ct = res.headers?.get ? res.headers.get('content-type') : '';
    const ab = await res.arrayBuffer();
    const content = Buffer.from(ab);
    if (!content.length) return null;
    const { ext, mime } = inferImageExtensionAndMime(trimmed, ct);
    return { content, mime, ext };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Converts external `<img src="https://...">` tags and remote image `path` attachments
 * into inline MIME CID attachments (`cid:...`) so delivered emails contain no external image links
 * while staying within Gmail's payload budget.
 */
export async function inlineCidEmailImages({
  html = '',
  attachments = [],
  maxTotalBytes = DEFAULT_MAX_TOTAL_IMAGE_BYTES,
  fetchFn = typeof fetch === 'function' ? fetch : null
} = {}) {
  const origHtml = String(html || '');
  const origAttachments = Array.isArray(attachments) ? attachments : [];
  if (!fetchFn && !origHtml.includes('data:image/')) {
    return { html: origHtml, attachments: origAttachments, inlinedCount: 0 };
  }

  const urlToCid = new Map();
  const cidAttachments = [];
  let usedBytes = 0;
  let seq = 0;

  // Keep non-remote-image attachments (e.g. .xlsx, .pdf, or already-buffered attachments)
  const keptAttachments = [];
  const remoteAttachmentCandidates = [];

  for (const att of origAttachments) {
    if (!att || typeof att !== 'object') continue;
    const isRemoteImage =
      typeof att.path === 'string' &&
      /^https?:\/\//i.test(att.path) &&
      (/\.(png|jpe?g|webp|gif)(?:\?|$)/i.test(att.path) || /\.(png|jpe?g|webp|gif)$/i.test(String(att.filename || '')));
    if (isRemoteImage) {
      remoteAttachmentCandidates.push(att.path);
    } else {
      if (att.content) {
        usedBytes += Buffer.isBuffer(att.content)
          ? att.content.length
          : Buffer.byteLength(String(att.content), att.encoding === 'base64' ? 'base64' : 'utf8');
      }
      keptAttachments.push(att);
    }
  }

  const imgSrcMatches = [];
  const imgTagRe = /<img\b([^>]*?)\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)')([^>]*)>/gi;
  let m;
  while ((m = imgTagRe.exec(origHtml)) !== null) {
    const rawUrl = m[2] || m[3] || '';
    if (/^(?:https?:\/\/|data:image\/)/i.test(decodeUnescapeHtmlAttr(rawUrl))) {
      imgSrcMatches.push(rawUrl);
    }
  }

  const allUrls = Array.from(new Set([...imgSrcMatches, ...remoteAttachmentCandidates]));

  for (const rawUrl of allUrls) {
    const decodedUrl = decodeUnescapeHtmlAttr(rawUrl);
    if (urlToCid.has(decodedUrl)) continue;
    const fetched = await fetchImageBuffer(decodedUrl, fetchFn);
    if (!fetched || !fetched.content?.length) continue;
    if (usedBytes + fetched.content.length > maxTotalBytes) {
      continue;
    }
    usedBytes += fetched.content.length;
    seq += 1;
    const cid = `rma_photo_${seq}@pingcon.local`;
    urlToCid.set(decodedUrl, cid);
    cidAttachments.push({
      filename: `proof_photo_${seq}.${fetched.ext}`,
      content: fetched.content,
      contentType: fetched.mime,
      cid,
      contentDisposition: 'inline'
    });
  }

  const rewrittenHtml = origHtml.replace(imgTagRe, (fullMatch, before, dqUrl, sqUrl, after) => {
    const rawUrl = dqUrl || sqUrl || '';
    const decodedUrl = decodeUnescapeHtmlAttr(rawUrl);
    const cid = urlToCid.get(decodedUrl);
    if (cid) {
      return `<img${before}src="cid:${cid}"${after}>`;
    }
    if (/^https?:\/\//i.test(decodedUrl)) {
      return '<span style="font-size:11px;color:#64748b;font-style:italic;">[Proof image omitted due to size or fetch limit]</span>';
    }
    return fullMatch;
  });

  return {
    html: rewrittenHtml,
    attachments: [...keptAttachments, ...cidAttachments],
    inlinedCount: cidAttachments.length
  };
}
