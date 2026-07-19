# OmniConvert

A file converter that runs **entirely in your browser**. Images, documents,
spreadsheets, structured data, audio, video and archives — converted on your own
machine, with no server involved at any point.

There is no backend. There is no upload. There is no account. The app is a static
bundle plus a set of WebAssembly engines that execute in Web Workers on your device.

---

## Quick start

```bash
npm install
npm run dev          # http://localhost:3000
```

`predev` and `prebuild` copy the engine binaries out of `node_modules` into
`public/wasm/` and generate the PWA icons, so a fresh clone works with no extra steps.

## Commands

## What it does

**Convert** — images, documents, spreadsheets, structured data, audio, video and
archives, across a directional support matrix (see below).

**Tools** — operations on files, not just format changes:

| Tool | Notes |
| --- | --- |
| Compress images | Lossless mode is genuinely pixel-identical; lossy modes state their cost |
| Remove background | Plain/near-plain backdrops, no model download |
| Remove metadata | Strips GPS, camera and timestamps without touching pixels |
| Rotate / flip / crop | Centred aspect-ratio presets |
| Add watermark | Text, positioned or tiled diagonally |
| OCR | Image and scanned PDF to text, English + Arabic |
| PDF merge / split / rotate / extract / compress | Pages copied structurally, so text stays selectable |

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev server on :3000 |
| `npm run build` | Static export into `out/` |
| `npm run serve:out` | Serve the built export on :4173 |
| `npm run typecheck` | Type-check the app *and* the service worker |
| `npm run lint` | ESLint |
| `npm run verify` | Drive the built export in headless Chrome and convert real files |
| `npm run verify:tools` | Drive every tool, and assert the quality claims hold |
| `npm run verify:pwa` | Assert the service worker registers, controls the page and precaches |
| `npm run verify:offline` | Warm the engines, go offline, reload, and convert again |
| `npm run desktop:dev` | Tauri desktop app in dev |
| `npm run desktop:build` | Bundle the desktop installers |

### Web / PWA

```bash
npm run build        # -> out/  (fully static, deploy anywhere)
npm run serve:out    # verify the export locally
```

`out/` is plain files. Deploy it to Netlify, Cloudflare Pages, GitHub Pages, S3 or
any static host. Nothing needs Node at runtime.

The PWA installs from any browser that supports it: the manifest, service worker,
icons and offline support are all wired up. Once an engine's WASM has been fetched
it is cached, so conversions keep working with no connection.

### Desktop (Tauri)

Requires the Rust toolchain — install it once from <https://rustup.rs>:

```bash
npm run desktop:dev      # dev window against the Next dev server
npm run desktop:build    # installers in src-tauri/target/release/bundle/
```

The Rust shell is intentionally almost empty. Conversions run in the webview
exactly as they do on the web, so the desktop build cannot drift from the web
build and there is no IPC surface to secure.

---

## How it works

### Static export shapes everything

The app is built with `output: "export"`. No server means no custom response
headers, which means **no COOP/COEP**, which means **no `SharedArrayBuffer`**.
That is why the ffmpeg engine uses the single-threaded `@ffmpeg/core` build:
slower on large video, but it works on any host with zero isolation setup.

### Tools are a separate axis from conversion

Most tools are *same-format* — compressing a JPEG yields a JPEG — and
`resolveEngine` deliberately treats `from === to` as unsupported, so none of
them could route through the conversion matrix. They live in their own registry
(`src/lib/tools/`) but reuse the queue, scheduler, progress, cancellation and
download plumbing, and appear in the same dropdown as conversions rather than
behind a mode switch.

### "Without losing quality" is only true of one mode

Compression offers three modes and each is labelled with what it costs.
**Lossless** re-packs the file so the decoded image is pixel-for-pixel identical
— that claim is asserted in `npm run verify:tools` by decoding both images and
comparing every channel value, not by trusting the byte count. Balanced and
Smallest are lossy and say so. A "compressed" file that came out larger is
discarded and the original returned instead.

### Every engine asset is same-origin

tesseract.js, by default, fetches its worker, core and language data from a
public CDN on first use. That would tell a third party that someone is running
OCR, and would break the installed app offline — so all of it is copied into
`public/wasm/` at build time, as with every other engine. The tools suite
asserts that no off-origin request is made.

### An engine's capability list is not evidence

ImageMagick reports SVG and ICO as supported formats. Its WASM build can decode
neither — SVG is delegated to an external `inkscape` binary that cannot exist in
WebAssembly, and ICO has no decode delegate at all. Both failed only at runtime,
on real files. The catalog therefore reflects what has actually been *converted*
in a browser, not what a library claims; `npm run verify` is what keeps it honest.

### Conversion support is directional, not symmetric

`src/lib/formats/catalog.ts` tracks `decode` and `encode` separately per format.
HEIC, AVIF, SVG and DOCX can be read but not written in a browser, so the UI —
which derives its target list from `encode` — simply never offers a direction that
would fail. The format table on `/formats` states these limits explicitly.

### Engines normalise their own sources

Routing is one engine per pair (`resolveEngine`). Where a conversion genuinely
needs two stages, the engine handles it internally: the image worker unpacks HEIC
to PNG with libheif before handing off to canvas or ImageMagick, so `heic → tiff`
works without any pipeline machinery.

| Engine | Handles |
| --- | --- |
| Canvas (`OffscreenCanvas`) | png/jpg/webp fast path — no WASM download at all |
| Browser `<img>` + canvas | **SVG and ICO decoding** — ImageMagick's WASM build cannot read either |
| ImageMagick WASM | tiff, bmp, gif, ico *encoding*, everything else |
| heic2any (libheif) | HEIC/HEIF sources |
| pdf-lib | PDF *generation* (images → PDF, plain text → PDF) |
| pdf.js | PDF *rasterisation* and text extraction |
| html2canvas + jsPDF | styled documents → PDF, preserving colours and layout |
| docx-preview | DOCX → PDF with original formatting and pagination |
| mammoth / marked / turndown | docx, md, html, txt, rtf (semantic targets) |
| SheetJS | xlsx, xls, csv, tsv, ods |
| js-yaml / fast-xml-parser / @iarna/toml / papaparse | json ↔ yaml ↔ xml ↔ toml ↔ csv |
| ffmpeg.wasm | all audio and video, plus video → gif |
| fflate + a small tar implementation | zip, tar, gz |

### Worker placement is per-engine, on purpose

Most engines run in a Web Worker. Three do not:

- **ffmpeg.wasm** and **pdf.js** already manage their own internal workers, and
  wrapping them would create nested workers, which Safari has historically broken.
- **Styled document → PDF** needs a real layout engine, and a worker has no DOM.

Forcing a uniform "everything in my worker" abstraction would trade real bugs for
a tidier diagram.

### Document → PDF keeps its design

Two paths, because the sources differ:

- **DOCX** renders through `docx-preview`, which reads OOXML formatting directly
  and lays the document into real page-sized sections. Each section becomes one
  PDF page, so fonts, sizes, colours, alignment, Word's border-based rules *and
  the original pagination* are preserved. `mammoth` is deliberately **not** used
  here — it produces clean semantic HTML and discards direct formatting, which is
  right for `docx → md/txt` and wrong for anything visual.
- **HTML / Markdown / RTF** flow as continuous documents and are sliced into A4
  pages, since they carry no intrinsic page size.

The page is therefore an image and its text is not selectable — an unavoidable
trade, since no browser API emits a styled *text-based* PDF. Plain `.txt` skips
this path entirely and produces real selectable text, having no design to preserve.

The iframe is sandboxed with `allow-same-origin` but deliberately **without**
`allow-scripts`: the DOM can be measured and painted, while a converted file's own
scripts never execute on our origin.

### Memory

Object URLs are revoked when a job is removed, `ImageBitmap`s are closed after use,
ffmpeg's virtual filesystem is emptied after every job, and the ZIP download streams
rather than holding two copies of every output in memory. These matter at batch size,
not on one file.

---

## Privacy

- No network request ever carries a user's file. There is no endpoint to carry it to.
- The WASM engines are **self-hosted**, not pulled from a CDN — a third party would
  otherwise learn which conversions you run.
- Converted outputs are mirrored into IndexedDB so a refresh doesn't lose work, and
  that store is **wiped whenever a new session starts**. `localStorage` is never used
  for file data.

## SEO

63 conversion pairs each get a statically generated landing page in English and
Arabic (126 pages), with unique copy, FAQ, JSON-LD (`SoftwareApplication`,
`FAQPage`, `BreadcrumbList`), canonical URLs and `hreflang` alternates, plus a
generated `sitemap.xml` and `robots.txt`.

The pair list is **hand-curated**, not the full matrix product. Every supported
pair works in the app; only conversions people actually search for get a page.
Cross-multiplying the matrix would emit hundreds of pages nobody wants, which
dilutes internal links and reads as doorway spam.

## Project layout

```
src/
  app/                 routes: /, /ar/, /convert/[pair]/, /formats/, sitemap, robots, manifest
  components/          UI — converter widget, queue, shell
  lib/
    convert/           engines + worker client + job runner
    formats/           format catalog, conversion matrix, type detection
    seo/               curated pairs, per-pair copy, JSON-LD
    store/             Zustand queue + session-scoped IndexedDB
  workers/             image.worker.ts, data.worker.ts
scripts/               wasm copy, icon generation, e2e verification
src-tauri/             desktop shell
```

## Verification

`npm run verify` drives the **built static export** in headless Chrome — picking
files through the real file input and clicking the real convert button — because
worker chunk URLs and WASM asset paths resolve differently once exported. That is
exactly the class of bug the dev server hides.

```bash
npm run build
npm run serve:out &
npm run verify -- http://localhost:4173 ./testdata
```
