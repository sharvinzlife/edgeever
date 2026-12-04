import { describe, expect, test } from "bun:test";
import { coverMetaTags, describeShare, resolveCoverSrc, toPublicImageUrl } from "./fork-share-cover.ts";

// Each piece was ported from the fork's scripts/og-preview.mjs, which upstream
// v2.39 needs only for og:image; the page-text and meta-block halves live in
// share-page.ts, which share-routes.test.mjs covers end to end.

const A = "/api/v1/resources/res_aaa/blob";
const B = "/api/v1/resources/res_bbb/blob";
const SVG = "https://deploy.example.com/button.svg";
const CF = "https://deploy.workers.cloudflare.com/button";
const BADGE = "https://img.shields.io/github/stars/tianma-if/edgeever?style=social";
const PNG = "https://cdn.example.com/cover.png";
const doc = (srcs) => ({
  type: "doc",
  content: [{ type: "paragraph", content: srcs.map((src) => ({ type: "image", attrs: { src } })) }],
});

describe("resolveCoverSrc", () => {
  test("defaults to the first image", () => {
    expect(resolveCoverSrc({ tags: [], contentJson: doc([A, B]) })).toBe(A);
  });

  test("walks gallery items in document order", () => {
    const d = {
      type: "doc",
      content: [
        { type: "image", attrs: { src: A } },
        { type: "edgeeverImageGallery", content: [{ type: "image", attrs: { src: B } }] },
      ],
    };
    expect(resolveCoverSrc({ tags: [], contentJson: d })).toBe(A);
  });

  test("ignores nodes without a src", () => {
    expect(resolveCoverSrc({ tags: [], contentJson: { type: "doc", content: [{ type: "image", attrs: {} }, null] } })).toBeNull();
  });

  test("a cover tag naming an id overrides the first image", () => {
    expect(resolveCoverSrc({ tags: ["prompts", "cover:res_bbb"], contentJson: doc([A, B]) })).toBe(B);
  });

  test("a cover tag naming a missing image falls back to the first image", () => {
    expect(resolveCoverSrc({ tags: ["cover:res_zzz"], contentJson: doc([A, B]) })).toBe(A);
  });

  test("no images returns null", () => {
    expect(resolveCoverSrc({ tags: [], contentJson: doc([]) })).toBeNull();
  });

  test("skips an svg or an extension-less badge when a raster image is present", () => {
    expect(resolveCoverSrc({ tags: [], contentJson: doc([SVG, A]) })).toBe(A);
    expect(resolveCoverSrc({ tags: [], contentJson: doc([`${SVG}?v=2`, A]) })).toBe(A);
    expect(resolveCoverSrc({ tags: [], contentJson: doc([BADGE, A]) })).toBe(A);
    expect(resolveCoverSrc({ tags: [], contentJson: doc([CF, A]) })).toBe(A);
    expect(resolveCoverSrc({ tags: [], contentJson: doc([BADGE, PNG]) })).toBe(PNG);
    expect(resolveCoverSrc({ tags: [], contentJson: doc([PNG, A]) })).toBe(PNG);
  });

  test("falls back to the first image when no image has a renderable type", () => {
    expect(resolveCoverSrc({ tags: [], contentJson: doc([BADGE, CF, SVG]) })).toBe(BADGE);
    expect(resolveCoverSrc({ tags: [], contentJson: doc([SVG]) })).toBe(SVG);
  });

  test("an explicit cover tag beats the renderable preference", () => {
    expect(resolveCoverSrc({ tags: ["cover:res_bbb"], contentJson: doc([SVG, B]) })).toBe(B);
    expect(resolveCoverSrc({ tags: ["cover:res_bbb"], contentJson: doc([BADGE, B]) })).toBe(B);
  });
});

describe("resolveCoverSrc video poster tag", () => {
  const videoDoc = {
    type: "doc",
    content: [{
      type: "paragraph",
      content: [{
        type: "edgeeverFileAttachment",
        attrs: { url: "/api/v1/resources/res_clip/blob", mimeType: "video/mp4" },
      }],
    }],
  };
  const POSTER = "/api/v1/resources/res_poster/blob";

  test("a cover tag naming a poster the note does not embed is used", () => {
    expect(resolveCoverSrc({ tags: ["instagram", "cover:res_poster"], contentJson: videoDoc })).toBe(POSTER);
  });

  test("a cover tag holding the whole poster src is used too", () => {
    expect(resolveCoverSrc({ tags: [`cover:${POSTER}`], contentJson: videoDoc })).toBe(POSTER);
  });

  test("a video note with no cover tag still has no cover", () => {
    expect(resolveCoverSrc({ tags: ["instagram"], contentJson: videoDoc })).toBeNull();
  });

  test("a cover tag naming something that is not a resource is not invented", () => {
    expect(resolveCoverSrc({ tags: ["cover:https://cdn/x.jpg"], contentJson: videoDoc })).toBeNull();
  });

  test("a poster tag is not used when the note has any image", () => {
    expect(resolveCoverSrc({ tags: ["cover:res_poster"], contentJson: doc([A]) })).toBe(A);
  });
});

describe("describeShare", () => {
  test("keeps underscores so identifiers stay intact", () => {
    expect(describeShare({ contentMarkdown: "see res_530dc5f2 for details" }))
      .toBe("see res_530dc5f2 for details");
  });

  test("replaces an image with nothing and keeps link text", () => {
    expect(describeShare({ contentMarkdown: "![shot](https://x/a.png) read [the docs](https://x/d) now" }))
      .toBe("read the docs now");
  });

  test("strips heading, emphasis, and quote markers, trims and caps the length", () => {
    expect(describeShare({ contentMarkdown: "# Title\n\n> quoted *bold* `code`" })).toBe("Title quoted bold code");
    expect(describeShare({ contentMarkdown: "  a\n\n   b  " })).toBe("a b");
    expect(describeShare({ contentMarkdown: "x".repeat(400) }).length).toBe(150);
    expect(describeShare({})).toBe("");
    expect(describeShare(null)).toBe("");
  });

  test("drops leading attachment embeds and starts at the prose", () => {
    expect(describeShare({
      contentMarkdown: "[instagram_premium_fastdl_1_1790284537.mp4](/api/v1/resources/res_f93ced3c5a2741f8a74aa26f43ae077a/blob)" +
        "\n\n> **TL;DR** A home ab/core circuit routine from an Instagram reel.",
    })).toBe("TL;DR A home ab/core circuit routine from an Instagram reel.");
  });

  test("drops a leading image so the attachment link behind it is reached", () => {
    expect(describeShare({
      contentMarkdown: "![card.jpg](/api/v1/resources/res_1/blob)\n\n" +
        "[clip.mp4](/api/v1/resources/res_2/blob)\n\n> **TL;DR** Slide then clip.",
    })).toBe("TL;DR Slide then clip.");
  });

  test("keeps the text of a leading link that is not an upload", () => {
    expect(describeShare({ contentMarkdown: "[the docs](https://x/d) are worth reading" }))
      .toBe("the docs are worth reading");
  });

  test("an attachment-only note has no description, a mid-note embed keeps its text", () => {
    expect(describeShare({ contentMarkdown: "[clip.mp4](/api/v1/resources/res_1/blob)" })).toBe("");
    expect(describeShare({ contentMarkdown: "See [clip.mp4](/api/v1/resources/res_1/blob) attached" }))
      .toBe("See clip.mp4 attached");
  });
});

describe("toPublicImageUrl", () => {
  test("maps an uploaded resource to the public share preview url, never the blob", () => {
    const url = toPublicImageUrl(A, "tok", "https://notes.example");
    expect(url).toBe("https://notes.example/api/public/shares/tok/resources/res_aaa/preview");
    expect(url).not.toContain("/blob");
  });

  test("uses an external url verbatim, and null src yields null", () => {
    expect(toPublicImageUrl("https://cdn/x.jpg", "tok", "https://notes.example")).toBe("https://cdn/x.jpg");
    expect(toPublicImageUrl(null, "tok", "https://notes.example")).toBeNull();
  });
});

describe("coverMetaTags", () => {
  test("emits og:image, a large card and twitter:image when a cover exists", () => {
    const html = coverMetaTags({ tags: [], contentJson: doc([A]) }, "tok", "https://notes.example");
    expect(html).toContain('<meta property="og:image" content="https://notes.example/api/public/shares/tok/resources/res_aaa/preview">');
    expect(html).toContain('<meta name="twitter:card" content="summary_large_image">');
    expect(html).toContain('<meta name="twitter:image" content=');
  });

  test("emits nothing when there is no cover", () => {
    expect(coverMetaTags({ tags: [], contentJson: doc([]) }, "tok", "https://notes.example")).toBe("");
  });

  test("escapes markup in the url so the tag cannot be broken out of", () => {
    const html = coverMetaTags({ tags: [], contentJson: doc(['https://cdn/x.jpg?a=1&b="2"']) }, "tok", "https://notes.example");
    expect(html).toContain("&amp;");
    expect(html).toContain("&quot;");
  });
});
