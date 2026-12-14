// Made-up bank statements in common Indian layouts. No real account data.
import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";

export const EXPECTED = [
  ["2026-12-01", "500", "expense", "UPI-GROCERY STORE MUMBAI"],
  ["2026-12-05", "2000", "expense", "ATM WITHDRAWAL"],
  ["2026-12-09", "20", "expense", "UPI-TEA STALL"],
  ["2026-12-09", "20", "expense", "UPI-TEA STALL"],
  ["2026-12-13", "50000", "income", "SALARY DECEMBER"],
];

const HEADINGS = [
  "Date",
  "Narration",
  "Chq./Ref.No.",
  "Withdrawal Amt.",
  "Deposit Amt.",
  "Closing Balance",
];
const ROWS = [
  ["01/12/26", "UPI-GROCERY", "000111222333", "500.00", "", "9,500.00"],
  ["", "STORE MUMBAI", "", "", "", ""],
  ["05/12/26", "ATM WITHDRAWAL", "000111222334", "2,000.00", "", "7,500.00"],
  ["09/12/26", "UPI-TEA STALL", "000111222335", "20.00", "", "7,480.00"],
  ["09/12/26", "UPI-TEA STALL", "000111222336", "20.00", "", "7,460.00"],
  ["13/12/26", "SALARY DECEMBER", "000111222337", "", "50,000.00", "57,460.00"],
];
const PREAMBLE = [
  "EXAMPLE BANK LTD",
  "Account No : XXXXXXXX0000",
  "Statement from 01/12/2026 to 14/12/2026",
];

export async function writeCsv(path) {
  const quote = (cell) => `"${cell}"`;
  await writeFile(
    path,
    [
      ...PREAMBLE,
      ...[HEADINGS, ...ROWS].map((row) => row.map(quote).join(",")),
      ",Statement Summary,,2540.00,50000.00,",
    ].join("\r\n"),
  );
}

/** A statement laid out as a web page and printed to PDF by the browser. */
export async function writePrintedPdf(browser, path) {
  const cell = (tag) => (value, i) =>
    `<${tag} style="text-align:${i > 2 ? "right" : "left"};padding:2px 6px">${value}</${tag}>`;
  const html = `<body style="font:11px Arial">${PREAMBLE.map((line) => `<p>${line}</p>`).join("")}
    <table style="width:100%;border-collapse:collapse"><tr>${HEADINGS.map(cell("th")).join("")}</tr>
    ${ROWS.map((row) => `<tr>${row.map(cell("td")).join("")}</tr>`).join("")}</table>
    <p>*** End of statement ***</p></body>`;
  const tree = await browser.send("Page.getFrameTree");
  await browser.send("Page.setDocumentContent", { frameId: tree.result.frameTree.frame.id, html });
  const printed = await browser.send("Page.printToPDF", { paperWidth: 8.27, paperHeight: 11.69 });
  await writeFile(path, Buffer.from(printed.result.data, "base64"));
}

// The older PDF password scheme (40-bit RC4), written out here so no tool is needed.
const PAD = Buffer.from("28bf4e5e4e758a4164004e56fffa01082e2e00b6d0683e802f0ca9fe6453697a", "hex");
const md5 = (...parts) => createHash("md5").update(Buffer.concat(parts)).digest();
function rc4(key, data) {
  const s = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 0, j = 0; i < 256; i++) {
    j = (j + s[i] + key[i % key.length]) & 255;
    [s[i], s[j]] = [s[j], s[i]];
  }
  let i = 0;
  let j = 0;
  return Buffer.from(
    data.map((byte) => {
      i = (i + 1) & 255;
      j = (j + s[i]) & 255;
      [s[i], s[j]] = [s[j], s[i]];
      return byte ^ s[(s[i] + s[j]) & 255];
    }),
  );
}

export async function writeLockedPdf(path, password) {
  const padded = Buffer.concat([Buffer.from(password), PAD]).subarray(0, 32);
  const owner = rc4(md5(padded).subarray(0, 5), padded);
  const id = md5(Buffer.from("example statement"));
  const permissions = Buffer.alloc(4);
  permissions.writeInt32LE(-4);
  const key = md5(padded, owner, permissions, id).subarray(0, 5);
  const user = rc4(key, PAD);
  const left = [40, 100, 230];
  const right = [420, 490, 565];
  const text = [HEADINGS, ...ROWS]
    .flatMap((row, line) =>
      row.map((value, i) => {
        if (!value) return "";
        const x = i < 3 ? left[i] : right[i - 3] - value.length * (line ? 5 : 4.6);
        return `BT /F1 9 Tf ${x} ${760 - line * 14} Td (${value}) Tj ET`;
      }),
    )
    .join("\n");
  const contentKey = md5(key, Buffer.from([5, 0, 0, 0, 0])).subarray(0, 10);
  const stream = rc4(contentKey, Buffer.from(text));
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    Buffer.concat([
      Buffer.from(`<< /Length ${stream.length} >>\nstream\n`),
      stream,
      Buffer.from("\nendstream"),
    ]),
    `<< /Filter /Standard /V 1 /R 2 /P -4 /O <${owner.toString("hex")}> /U <${user.toString("hex")}> >>`,
  ];
  let file = Buffer.from("%PDF-1.4\n");
  const offsets = objects.map((body, i) => {
    const at = file.length;
    file = Buffer.concat([
      file,
      Buffer.from(`${i + 1} 0 obj\n`),
      Buffer.from(body),
      Buffer.from("\nendobj\n"),
    ]);
    return at;
  });
  const xref = file.length;
  const entries = offsets.map((at) => `${String(at).padStart(10, "0")} 00000 n \n`).join("");
  const hex = id.toString("hex");
  await writeFile(
    path,
    Buffer.concat([
      file,
      Buffer.from(
        `xref\n0 7\n0000000000 65535 f \n${entries}trailer\n<< /Size 7 /Root 1 0 R /Encrypt 6 0 R /ID [<${hex}><${hex}>] >>\nstartxref\n${xref}\n%%EOF`,
      ),
    ]),
  );
}
