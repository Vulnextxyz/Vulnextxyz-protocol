import crypto from 'node:crypto';

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", '#10003': ' ', '#x27': "'" };
const decode = (s) => s.replace(/&(amp|lt|gt|quot|#39|#10003|#x27);/g, (_, e) => ENTITIES[e]);

// Human-readable strings of an HTML page: block text plus the attributes a reader or screen reader meets.
export function segments(html) {
  const body = html.replace(/<(script|style)[\s\S]*?<\/\1>/g, ' ');
  const attrs = [...body.matchAll(/(?:\s(?:aria-label|alt|title|placeholder|data-k)|name="description" content)="([^"]*)"/g)].map((m) => m[1]);
  const text = body
    .replace(/<\/?(?:p|div|li|h[1-6]|section|article|header|footer|nav|summary|details|figure|figcaption|dt|dd|pre|text|button|a|ul|ol|title)\b[^>]*>/g, '\n')
    .replace(/<[^>]+>/g, ' ')
    .split('\n');
  return [...text, ...attrs].map((s) => decode(s).replace(/\s+/g, ' ').trim()).filter(Boolean);
}

export function bigrams(list) {
  const out = new Set();
  for (const s of list) for (const sentence of s.split(/[.!?;:·|]+/)) {
    const words = sentence.toLowerCase().match(/(?<![a-z0-9])[a-z]+(?:['’][a-z]+)?(?![a-z0-9])/g) || [];
    for (let i = 1; i < words.length; i++) out.add(words[i - 1] + ' ' + words[i]);
  }
  return out;
}

export const hash = (s) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 12);
