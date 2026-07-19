/** Builds a DOCX exercising colour, font, size, alignment and a Word rule. */
import { zipSync } from "fflate";
import { writeFileSync } from "node:fs";

const enc = new TextEncoder();

const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

/** sz is in half-points, so 24 = 12pt. */
function run(text, { font, color, sz, bold } = {}) {
  const props = [
    font ? `<w:rFonts w:ascii="${font}" w:hAnsi="${font}"/>` : "",
    bold ? "<w:b/>" : "",
    color ? `<w:color w:val="${color}"/>` : "",
    sz ? `<w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/>` : "",
  ].join("");
  return `<w:r><w:rPr>${props}</w:rPr><w:t xml:space="preserve">${text}</w:t></w:r>`;
}

function para(runs, { align } = {}) {
  const props = align ? `<w:pPr><w:jc w:val="${align}"/></w:pPr>` : "";
  return `<w:p>${props}${runs}</w:p>`;
}

/** Word draws a horizontal line as a bottom border on an empty paragraph. */
function rule(color = "888888", size = 6) {
  return `<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="${size}" w:space="1" w:color="${color}"/></w:pBdr></w:pPr></w:p>`;
}

const body = [
  para(run("Fidelity Probe", { bold: true, color: "7B1FA2", sz: 44, font: "Georgia" }), { align: "center" }),
  rule(),
  para(run("Body text is 12pt Times New Roman.", { font: "Times New Roman", sz: 24 })),
  para(run("This line is right-aligned and teal.", { color: "00695C", sz: 24 }), { align: "right" }),
  para(run("This line is centered.", { sz: 24 }), { align: "center" }),
  para(run("This line is 18pt Georgia in blue.", { font: "Georgia", color: "1565C0", sz: 36 })),
  para(run("This line is 9pt grey.", { color: "777777", sz: 18 })),
  rule("E64A19", 18),
  para(run("Below a thick orange rule.", { sz: 24 })),
  para(run("Final paragraph — all of this must fit one page.", { sz: 24 })),
].join("");

// Section properties: A4 (11906 x 16838 twips) with 1in (1440 twip) margins.
// Every real Word document carries these; without them a renderer has no page
// size to honour and can only size to content.
const sectPr = `<w:sectPr>
<w:pgSz w:w="11906" w:h="16838"/>
<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/>
</w:sectPr>`;

const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:body>${body}${sectPr}</w:body></w:document>`;

writeFileSync(
  "testdata/rich.docx",
  zipSync({
    "[Content_Types].xml": enc.encode(contentTypes),
    "_rels/.rels": enc.encode(rels),
    "word/document.xml": enc.encode(doc),
  }),
);

console.log("wrote testdata/rich.docx");
