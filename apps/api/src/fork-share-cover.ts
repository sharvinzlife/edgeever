/**
 * Fork-only: the `og:image` cover a public share page advertises.
 *
 * Upstream's share page emits og:title/description/url and a `summary` card.
 * Crawlers still preview such a note without a picture, and at least WhatsApp
 * drops an `og:image` above roughly 600 KB, so an uploaded photo is advertised
 * through its preview derivative (`/preview`) instead of the original blob.
 */

/**
 * Trashing a note keeps its `memo_shares` row, so a link already sent works
 * again once the note is restored. The public routes already hide a trashed
 * note (`m.is_deleted = 0`), so the link answers exactly like an unknown token
 * while it sits in the trash. Permanent delete and emptying the trash drop the
 * row, and trashing is the only soft-delete path that reads this constant.
 */
export const FORK_KEEP_SHARES_ON_TRASH = true;

/** Escape a value for safe interpolation inside a double-quoted HTML attribute. */
const escapeHtmlAttribute = (value: string | null | undefined) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const RESOURCE_SRC = /^\/api\/v1\/resources\/([^/]+)\/blob\/?$/;
const RASTER_SRC = /\.(?:png|jpe?g|webp|gif|avif|bmp)(?:[?#]|$)/i;
const RESOURCE_ID = /^res_[A-Za-z0-9_-]+$/;

type TiptapNode = {
  type?: string;
  attrs?: Record<string, unknown>;
  content?: TiptapNode[];
};

/** The resource id from an uploaded-image src, or null for external URLs. */
const resourceIdOf = (src: unknown) => {
  const match = RESOURCE_SRC.exec(String(src ?? ""));
  return match?.[1] ?? null;
};

/** attrs.src of every image node (incl. gallery items), in document order. */
const collectImageSrcs = (doc: unknown) => {
  const srcs: string[] = [];
  const seen = new Set<string>();
  const walk = (node: unknown) => {
    if (!node || typeof node !== "object") return;
    const current = node as TiptapNode;
    const src = current.attrs?.src;
    if (current.type === "image" && typeof src === "string" && src.trim()) {
      if (!seen.has(src)) {
        seen.add(src);
        srcs.push(src);
      }
    }
    if (Array.isArray(current.content)) current.content.forEach(walk);
  };
  walk(doc);
  return srcs;
};

/**
 * Only two kinds are known to be renderable: an upload served from our own
 * resource route, and a URL naming a raster format. `img.shields.io` and the
 * Cloudflare deploy button serve SVG from extension-less URLs.
 */
const isRenderableSrc = (src: string) => RESOURCE_SRC.test(src) || RASTER_SRC.test(src);

/** The first renderable image, else the first image, else nothing. */
const defaultCoverSrc = (images: string[]) => images.find(isRenderableSrc) ?? images[0] ?? null;

/**
 * The resource id a `cover:` tag names, whether it holds a bare id (`res_abc`)
 * or a whole uploaded-resource src. Null when it names neither.
 */
const coverResourceId = (wanted: string) =>
  resourceIdOf(wanted) ?? (RESOURCE_ID.test(wanted) ? wanted : null);

const srcForResourceId = (id: string) => `/api/v1/resources/${id}/blob`;

/**
 * The cover src for a share: a `cover:` tag naming a present image, else the
 * default cover.
 *
 * A tag naming an uploaded resource the note does not embed is honoured only
 * when the note has no image of its own. That is the video case: the clip is a
 * plain attachment link, and the poster frame uploaded beside it is named by
 * `cover:<poster id>`, so there is no image node to find.
 */
export const resolveCoverSrc = (share: { tags?: unknown; contentJson?: unknown } | null | undefined) => {
  const images = collectImageSrcs(share?.contentJson);
  const marker = (Array.isArray(share?.tags) ? share.tags : [])
    .find((tag): tag is string => typeof tag === "string" && tag.toLowerCase().startsWith("cover:"));
  if (marker) {
    const wanted = marker.slice(marker.indexOf(":") + 1).trim();
    const hit = images.find((src) => src === wanted || resourceIdOf(src) === wanted);
    if (hit) return hit;
    if (images.length === 0) {
      const id = coverResourceId(wanted);
      if (id) return srcForResourceId(id);
    }
  }
  return defaultCoverSrc(images);
};

/**
 * Map a note image src to a URL a crawler can fetch without auth. Uploaded
 * images point at the `/preview` derivative, never at `/blob`: WhatsApp drops
 * an `og:image` somewhere above ~600 KB, and `/preview` falls back to the
 * original, so this URL is always fetchable.
 */
export const toPublicImageUrl = (src: string | null | undefined, token: string, baseUrl: string) => {
  if (!src) return null;
  const id = resourceIdOf(src);
  const path = id
    ? `/api/public/shares/${encodeURIComponent(token)}/resources/${encodeURIComponent(id)}/preview`
    : src;
  if (/^https?:\/\//i.test(path)) return path;
  return `${String(baseUrl).replace(/\/+$/, "")}${path.startsWith("/") ? path : `/${path}`}`;
};

/**
 * The media a note opens with. `/sd` writes one embed per uploaded file ahead
 * of any prose, and an attachment's Markdown link text is its filename, which
 * is noise at the front of a link preview. Only a link to an uploaded resource
 * counts: a note that opens by linking to the wider web keeps its text.
 */
const LEADING_MEDIA = /^(?:\s*!\[[^\]]*\]\([^)]*\)|\s*\[[^\]]*\]\([^)]*\/resources\/[^)]*\))+/;

/**
 * A short plain-text summary of a share's markdown for og:description.
 * Underscores are left intact: they are far more common inside the resource
 * ids the app writes than as emphasis markers.
 */
export const describeShare = (share: { contentMarkdown?: unknown } | null | undefined) => {
  const markdown = typeof share?.contentMarkdown === "string" ? share.contentMarkdown : "";
  return markdown
    .replace(LEADING_MEDIA, "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[`*#>]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 150);
};

/**
 * The og:image and card tags for a readable share page, or "" when there is no
 * public cover. A locked, expired, missing or trashed note never reaches this:
 * its page has no readable body, so it advertises no image.
 */
export const coverMetaTags = (share: { tags?: unknown; contentJson?: unknown } | null | undefined, token: string, baseUrl: string) => {
  const imageUrl = toPublicImageUrl(resolveCoverSrc(share), token, baseUrl);
  if (!imageUrl) return "";
  return `<meta property="og:image" content="${escapeHtmlAttribute(imageUrl)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="${escapeHtmlAttribute(imageUrl)}">`;
};
