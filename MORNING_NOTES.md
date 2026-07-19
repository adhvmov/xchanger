# Morning notes

## Latest session: the 32767 fix, plus a tools layer

**The canvas limit.** Can't be raised — it's a hard browser limit. But it's now
irrelevant: long documents render a few pages at a time instead of one giant
canvas, so the ceiling is gone entirely and peak memory dropped from
"whole document" to "a few pages". A 20-page file used to try to allocate one
~140MB buffer; it now works and came out 14.4MB → 9.5MB. Also fixed a stray
blank final page every document was getting.

**New: a tools layer.** Nine tools beyond format conversion — compress, remove
background, remove metadata, rotate/flip/crop, watermark, OCR, and PDF
merge/split/rotate/extract/compress. They appear in the same dropdown as
conversions, and in the bulk menu so you can compress a whole folder at once.

**On "compress without losing quality"** — I took that literally. Lossless is
the default and is genuinely lossless: the test asserts it by decoding both
images and comparing every channel value, not by trusting file size. The test
PNG goes 21,857 → 358 bytes with **zero** pixels changed. The lossy modes are
there too, each labelled with what it actually costs, because "smaller and
identical" has a real ceiling and pretending otherwise would be a lie the
output would eventually expose.

**On background removal** — this is the algorithmic version: it erases inwards
from the edges, so it's excellent on plain backdrops (product shots, logos,
screenshots) and won't cope with a busy photographic background. I deliberately
did *not* ship the ML version: the models are 44MB+ and are normally pulled from
a third-party CDN on first use, which would break both the offline PWA and the
privacy claim that's the whole product. Same reasoning drove OCR — tesseract
would have phoned home too, so its engine and language data are self-hosted, and
the test suite asserts no off-origin request is ever made. If you want ML
background removal later, it's viable, but only self-hosted.

**Also new:** 11 tool landing pages in both locales. "Compress image" and
"remove background" carry far more search volume than most format pairs.

Verification is now **38 conversions, 13 tools, 9 PWA, 8 offline**, all green.
The offline suite was extended to cover the new engines specifically, because
they load their assets differently from the old ones and "works offline" was
otherwise being asserted for a surface that had never been tested.

One subtlety worth knowing: `avif_enc.wasm` is 3.3MB, which exceeds serwist's
precache size limit, so it is *not* in the precache manifest. It still works
offline because serwist's catch-all runtime rule caches it on first use — i.e.
AVIF compression needs one online run before it works offline, exactly like the
other lazily-loaded engines. That is now covered by a test rather than assumed.

---


Built overnight. It builds, it exports, and the conversions genuinely work —
verified by driving the built export in a real browser, not just by typechecking.

```bash
npm install
npm run dev            # http://localhost:3000
```

---

## Two things that need *your* hands

**1. Your C: drive is completely full — 0 bytes free.**
This broke `npm install` partway through the night with `ENOSPC`. I worked around
it by pointing npm's cache at the D: drive rather than deleting anything of yours:

```
npm config set cache "D:\npm-cache"
```

Your original 13GB cache is still sitting at `C:\Users\DELL\AppData\Local\npm-cache`
and is safe to delete whenever you like. A full system drive will keep causing
odd failures well beyond this project, so it's worth clearing regardless.

**2. Rust isn't installed, so I could not run the desktop build.**
Everything else for Tauri is in place and `tauri info` validates the config —
WebView2 and the MSVC build tools are both present, only the toolchain is missing.
Install once from <https://rustup.rs>, then:

```bash
npm run desktop:dev
npm run desktop:build
```

I scaffolded `src-tauri/` fully (config, Cargo.toml, entry points, all platform
icons), but **`tauri build` is unverified** — that's the one item in the brief I
could not check myself.

---

## What's verified working

`npm run verify` drives the **built static export** in headless Chrome — real file
input, real convert button — and all 22 cases pass. Two more suites check the
claims the conversion tests can't:

- `npm run verify:pwa` — 9/9. Manifest fields, icons that actually resolve, and
  the worker genuinely registering *and controlling the page*, not just being served.
- `npm run verify:offline` — 5/5. Warms each engine online, switches Chrome to
  offline, **reloads**, and converts again. The app shell and all four engine
  families (ImageMagick, ffmpeg, pdf.js, pure-JS) work with no connection.
  This one matters because the engines are deliberately *not* precached, so
  offline support rests entirely on the runtime cache rule firing — and ffmpeg
  was the doubtful case, since it spawns its own worker. It works.

Two bugs worth knowing about, because both passed the build, passed typecheck,
and failed only at runtime:

- **The PWA never actually installed.** On Windows, serwist writes nested
  `public/` assets into the precache manifest with backslashes
  (`/wasm\magick.wasm`). That URL can't be fetched, so worker installation died
  with a `Cache.put()` network error and sat in `installing` forever — while the
  manifest, icons and `sw.js` all looked perfectly healthy from outside. Repaired
  in `scripts/fix-sw-manifest.mjs`; serwist's own `exclude`/`manifestTransforms`
  hooks can't reach it. Nothing was registering the worker either.
- **Every HTML→Markdown conversion crashed** with `document is not defined`.
  Turndown parses HTML with `DOMParser`, which doesn't exist in a Web Worker. It
  now gets a real node built by `domino`.

The verified matrix:

| Conversion | Engine |
| --- | --- |
| png → jpg, webp | Canvas (`OffscreenCanvas`), no WASM at all |
| png → tiff | ImageMagick WASM |
| png → pdf | pdf-lib |
| pdf → jpg (multi-page), pdf → txt | pdf.js |
| json → yaml, json → xml | js-yaml / fast-xml-parser |
| csv → json, csv → xlsx | papaparse / SheetJS |
| md → html, md → pdf | marked / html2canvas + jsPDF |
| docx → html, docx → md | mammoth / turndown + domino |
| docx → pdf | docx-preview, original formatting + pagination |
| styled html → pdf | html2canvas + jsPDF, colours and layout preserved |
| wav → mp3, wav → flac | ffmpeg.wasm |
| webm → mp4, webm → gif | ffmpeg.wasm |
| zip → tar, zip → gz | fflate + hand-rolled tar |
| webm → mp3 on a silent clip | **correctly refused**, with a message saying why |

That last row is an assertion, not a skip: the fixture has no audio track, and the
app is expected to explain that rather than fail generically.

Also checked: `npm run build` and `npm run lint` are clean, `tsc --noEmit` passes
for both the app and the service worker, and five pages across both locales load
with **zero console errors and zero failed requests**.

Fixtures live in `testdata/` (88KB, committed) so verification runs from a fresh clone.

## Format coverage after real-file testing

Testing with real-world files found two conversions that were advertised but
always failed, and several formats that were simply missing:

- **SVG and ICO were broken.** ImageMagick's `supportedFormats` reports both as
  readable, but its WASM build has no decoder for either — SVG is delegated to an
  external `inkscape` binary, and ICO raises `NoDecodeDelegateForThisImageFormat`.
  **The engine's own capability list is not trustworthy**; only a real conversion
  is. Both now decode through the browser's native `<img>` support instead.
- **Added as readable sources:** WMV, FLV, MPEG, 3GP, WMA (the ffmpeg build
  already had the codecs — they were just never listed), plus ODT, PPTX and ODP
  (ZIP+XML, no new engine needed).
- **Legacy `.doc` and `.ppt`** are OLE2 binaries with no viable client-side
  parser. They are now *recognised* and the UI names the format and says to
  re-save as `.docx`/`.pptx`, instead of a generic "unsupported file".

### Not covered by the automated suite

- **WMV / FLV / MPEG / 3GP / WMA transcoding.** Detection and routing are
  verified (a `.wmv` is recognised and offers MP4/MP3/…), and the decoders are
  present in the ffmpeg binary — but I could not generate real fixtures for these
  locally, so the actual transcode is **unproven**. Try your `.wmv` first.
- **PPTX/ODP are text extraction only** — slide text and titles come through;
  layouts, themes and graphics do not. Declared on the format, not discovered.

## What's stubbed, limited, or deliberately excluded

Nothing is faked. Where something can't be done properly in a browser, it's
excluded from the format catalog so the UI never offers it:

- **HEIC / AVIF / SVG output** — no browser can encode these. HEIC and AVIF have no
  encoder available client-side, and "SVG output" would mean bitmap tracing, which
  is a different problem entirely. All three work fine as *sources*.
- **DOCX output** — mammoth reads DOCX well; writing valid OOXML has no good
  client-side library. DOCX → pdf/html/md/txt all work.
- **`docx → html` still uses mammoth**, so that output is clean semantic HTML
  *without* the original colours and fonts — unlike `docx → pdf`, which now
  preserves them via docx-preview. If you want the HTML output to look like the
  Word file too, that's the same renderer pointed at a different serializer;
  say the word. Kept as-is for now because semantic HTML is usually what people
  want when converting to HTML, and it's what `docx → md` depends on.
- **Document → PDF is rendered, so its text is not selectable.** It preserves
  colours, headings, tables and layout by laying the document out in an offscreen
  iframe and painting it — which means each page is an image. No browser API emits
  a styled *text-based* PDF, so this is the trade. Plain `.txt` skips this path and
  still produces real selectable text.
- **RTF is best-effort** — control words are stripped to text; styling is lost.
- **PSD, CAD, DRM media** — out of scope, and stated as such on `/formats`.
- **Large video is slow.** Inherent to single-threaded ffmpeg.wasm (see below).

## Decisions you may want to revisit

**Webpack, not Turbopack.** `@serwist/next` is a webpack plugin and Next 16
defaults to Turbopack, which failed the build outright. Both `dev` and `build` are
pinned to `--webpack`. Keeping them on the *same* bundler also matters here: worker
chunk URLs and WASM paths are exactly what differs between the two. If you'd rather
have Turbopack, the path is serwist's configurator mode or `@serwist/turbopack`.

**Single-threaded ffmpeg.** The multi-threaded core needs `SharedArrayBuffer`,
which needs COOP/COEP response headers, which a static export cannot send. This is
a hard constraint of the "no backend" requirement, not a tuning choice. If you ever
put this behind a host that can set headers, switching to `@ffmpeg/core-mt` is the
single biggest video performance win available.

**63 SEO pages, not ~300.** The supported matrix cross-multiplied would be a few
hundred pages, most of them junk nobody searches for (`bmp-to-tiff`). Every
supported pair still works in the app; only curated pairs get a page. Add more in
`src/lib/seo/pairs.ts` — they're validated against `canConvert`, so a page can
never exist for a conversion that would fail.

**`xlsx` is npm's 0.18.5**, which is the deprecated/vulnerable line — SheetJS moved
distribution to their own CDN. For a tool that never sends data anywhere it's a
low-risk call, but if you want it clean, install from
`https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz`.

**Two postbuild scripts are workarounds for upstream bugs**, and both should be
deleted if the upstream fixes land:

- `scripts/flatten-rsc-payloads.mjs` — Next 16 writes RSC prefetch payloads as a
  nested directory tree but the client requests them dot-joined, so every
  `<Link>` prefetch 404'd. Only adds files, so it's harmless once fixed.
- `scripts/fix-sw-manifest.mjs` — the serwist Windows path bug above. This one
  edits string literals inside the minified worker, so if a serwist upgrade
  changes the manifest format, `npm run verify:pwa` is what will tell you.

## Known rough edges

- One lint warning remains: TanStack Virtual's `useVirtualizer` can't be memoized
  by React Compiler, so the queue list component is skipped for auto-memoization.
  Harmless, and unavoidable short of dropping the library.
- Video conversion beyond a few MB will be genuinely slow. There's a size warning
  in the UI, but no chunking — a very large video will take minutes.
- The Arabic translation is mine and reads correctly, but a native reviewer would
  likely tighten the marketing copy.
- I couldn't test HEIC end-to-end — no HEIC fixture I could generate locally. The
  code path is wired (heic2any → PNG → canvas/magick) but is the one *image* path
  not covered by `npm run verify`. Drop an iPhone photo in to confirm. Given that
  two of the three engine paths I *did* newly cover turned out to be broken, I'd
  treat this as genuinely unknown rather than probably-fine.

## Suggested next steps

1. Install Rust and confirm `npm run desktop:build` produces installers.
2. Test with a real HEIC photo and a large (100MB+) video — the two paths I
   couldn't exercise. Add a HEIC fixture to `testdata/` while you're there so
   `npm run verify` covers it permanently.
3. Set `NEXT_PUBLIC_SITE_URL` to the real domain before deploying; canonical URLs
   and the sitemap currently default to `https://omniconvert.app`.
4. Deploy `out/` anywhere static, then run Lighthouse — the landing pages are light
   and defer all WASM, so LCP should be strong, but I haven't measured it.
5. Consider adding image EXIF stripping as an explicit privacy feature; it fits the
   product's positioning and is a small change in the image engine.

## Commit log

Twelve commits, each a working state. Notable ones:

- `Scaffold Next.js 16 app configured for static export` — locked the export
  contract before any heavy dependency landed.
- `Wire up serwist service worker on the webpack build path` — the Turbopack fight.
- `Load the UMD ffmpeg core instead of the ESM build` — built and typechecked
  cleanly, failed only at runtime. Exactly why the verification script drives the
  real export instead of trusting the dev server.
