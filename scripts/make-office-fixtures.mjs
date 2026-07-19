/**
 * Builds minimal-but-valid ODT, ODP and PPTX fixtures.
 *
 * Real files from the wild are the better test, but they cannot be committed;
 * these exercise the same container layout and element names the readers
 * depend on, so a parsing regression still fails the suite.
 */
import { zipSync } from "fflate";
import { writeFileSync } from "node:fs";

const enc = new TextEncoder();

// ------------------------------------------------------------------- ODT
const odtContent = `<?xml version="1.0" encoding="UTF-8"?>
<office:document-content
  xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"
  xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0">
  <office:body><office:text>
    <text:h text:outline-level="1">OpenDocument Heading</text:h>
    <text:p>First paragraph of the ODT fixture.</text:p>
    <text:p>Second paragraph with a line<text:line-break/>break inside it.</text:p>
    <text:h text:outline-level="2">Subheading</text:h>
    <text:p>Closing paragraph.</text:p>
  </office:text></office:body>
</office:document-content>`;

const odtManifest = `<?xml version="1.0" encoding="UTF-8"?>
<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0">
<manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.text"/>
<manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/>
</manifest:manifest>`;

writeFileSync(
  "testdata/sample.odt",
  zipSync({
    // ODF requires `mimetype` first and uncompressed; fflate stores it fine
    // for our reader, which only looks at content.xml.
    mimetype: enc.encode("application/vnd.oasis.opendocument.text"),
    "META-INF/manifest.xml": enc.encode(odtManifest),
    "content.xml": enc.encode(odtContent),
  }),
);

// ------------------------------------------------------------------- ODP
const odpContent = `<?xml version="1.0" encoding="UTF-8"?>
<office:document-content
  xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"
  xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0"
  xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0">
  <office:body><office:presentation>
    <draw:page draw:name="page1">
      <draw:frame><draw:text-box>
        <text:p>First Slide Title</text:p>
        <text:p>A bullet on the first slide.</text:p>
      </draw:text-box></draw:frame>
    </draw:page>
    <draw:page draw:name="page2">
      <draw:frame><draw:text-box>
        <text:p>Second Slide Title</text:p>
        <text:p>Another bullet.</text:p>
      </draw:text-box></draw:frame>
    </draw:page>
  </office:presentation></office:body>
</office:document-content>`;

writeFileSync(
  "testdata/sample.odp",
  zipSync({
    mimetype: enc.encode("application/vnd.oasis.opendocument.presentation"),
    "content.xml": enc.encode(odpContent),
  }),
);

// ------------------------------------------------------------------ PPTX
function slide(title, bullet) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
       xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
<p:cSld><p:spTree>
  <p:sp><p:txBody>
    <a:p><a:r><a:t>${title}</a:t></a:r></a:p>
    <a:p><a:r><a:t>${bullet}</a:t></a:r></a:p>
  </p:txBody></p:sp>
</p:spTree></p:cSld></p:sld>`;
}

const pptxTypes = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
</Types>`;

writeFileSync(
  "testdata/sample.pptx",
  zipSync({
    "[Content_Types].xml": enc.encode(pptxTypes),
    "_rels/.rels": enc.encode(
      `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/></Relationships>`,
    ),
    "ppt/presentation.xml": enc.encode(
      `<?xml version="1.0" encoding="UTF-8"?><p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"/>`,
    ),
    "ppt/slides/slide1.xml": enc.encode(
      slide("Quarterly Overview", "Revenue grew across all regions."),
    ),
    "ppt/slides/slide2.xml": enc.encode(
      slide("Next Steps", "Ship the converter."),
    ),
  }),
);

// -------------------------------------------------------------------- SVG
writeFileSync(
  "testdata/sample.svg",
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 160">
  <rect width="240" height="160" fill="#0d1013"/>
  <circle cx="120" cy="80" r="52" fill="none" stroke="#3de3b9" stroke-width="16"/>
  <text x="120" y="146" font-family="sans-serif" font-size="18" fill="#3de3b9" text-anchor="middle">SVG</text>
</svg>`,
);

console.log("wrote sample.odt, sample.odp, sample.pptx, sample.svg");
