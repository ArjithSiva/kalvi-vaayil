import 'regenerator-runtime/runtime.js';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, degrees, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import QRCode from 'qrcode';

const require = createRequire(import.meta.url);

function fontBytes(file: string): Uint8Array {
  return fs.readFileSync(require.resolve(`@fontsource/noto-sans-tamil/files/${file}`));
}

export interface CertificatePdfInput {
  recipientName: string;
  workshopTitle: string;
  certificateNumber: string;
  issuedAt: Date;
  attendancePercent: number;
  quizScore: number | null;
  verifyUrl: string;
  revoked: boolean;
}

interface FontSet {
  latin: PDFFont;
  tamil: PDFFont;
  latinBold: PDFFont;
  tamilBold: PDFFont;
}

const isTamil = (cp: number) => cp >= 0x0b80 && cp <= 0x0bff;
const isJoiner = (cp: number) => cp === 0x200c || cp === 0x200d;

/** Splits text into runs that each use a single font (Tamil glyphs vs Latin/digits). */
export function splitScriptRuns(text: string): Array<{ text: string; tamil: boolean }> {
  const runs: Array<{ text: string; tamil: boolean }> = [];
  for (const char of text) {
    const cp = char.codePointAt(0) ?? 0;
    const last = runs[runs.length - 1];
    // The Tamil font has no Latin punctuation, so only Tamil letters (and joiners inside them) use it.
    const tamil = isTamil(cp) || (isJoiner(cp) && Boolean(last?.tamil));
    if (last && last.tamil === tamil) last.text += char;
    else runs.push({ text: char, tamil });
  }
  return runs;
}

function mixedWidth(fonts: FontSet, text: string, size: number, bold: boolean): number {
  return splitScriptRuns(text).reduce((sum, run) => {
    const font = run.tamil
      ? bold
        ? fonts.tamilBold
        : fonts.tamil
      : bold
        ? fonts.latinBold
        : fonts.latin;
    return sum + font.widthOfTextAtSize(run.text, size);
  }, 0);
}

function drawCentered(
  page: PDFPage,
  fonts: FontSet,
  text: string,
  y: number,
  size: number,
  opts: { bold?: boolean; color?: [number, number, number]; maxWidth?: number } = {},
): void {
  const bold = opts.bold ?? false;
  let fontSize = size;
  const maxWidth = opts.maxWidth ?? page.getWidth() - 160;
  // Shrink long names/titles to fit on one line
  while (fontSize > 12 && mixedWidth(fonts, text, fontSize, bold) > maxWidth) fontSize -= 1;
  let x = (page.getWidth() - mixedWidth(fonts, text, fontSize, bold)) / 2;
  const [r, g, b] = opts.color ?? [0.1, 0.1, 0.15];
  for (const run of splitScriptRuns(text)) {
    const font = run.tamil
      ? bold
        ? fonts.tamilBold
        : fonts.tamil
      : bold
        ? fonts.latinBold
        : fonts.latin;
    page.drawText(run.text, { x, y, size: fontSize, font, color: rgb(r, g, b) });
    x += font.widthOfTextAtSize(run.text, fontSize);
  }
}

/** Renders a bilingual (Tamil + English) A4-landscape completion certificate with a verification QR code. */
export async function renderCertificatePdf(input: CertificatePdfInput): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  pdf.setTitle(`Certificate ${input.certificateNumber}`);
  pdf.setProducer('Kalvi Vaayil');

  const fonts: FontSet = {
    latin: await pdf.embedFont(fontBytes('noto-sans-tamil-latin-400-normal.woff'), {
      subset: true,
    }),
    latinBold: await pdf.embedFont(fontBytes('noto-sans-tamil-latin-700-normal.woff'), {
      subset: true,
    }),
    tamil: await pdf.embedFont(fontBytes('noto-sans-tamil-tamil-400-normal.woff'), {
      subset: true,
    }),
    tamilBold: await pdf.embedFont(fontBytes('noto-sans-tamil-tamil-700-normal.woff'), {
      subset: true,
    }),
  };

  const page = pdf.addPage([842, 595]);
  const { width, height } = page.getSize();
  const accent: [number, number, number] = [0.6, 0.35, 0.05];

  page.drawRectangle({
    x: 24,
    y: 24,
    width: width - 48,
    height: height - 48,
    borderColor: rgb(...accent),
    borderWidth: 3,
  });
  page.drawRectangle({
    x: 34,
    y: 34,
    width: width - 68,
    height: height - 68,
    borderColor: rgb(...accent),
    borderWidth: 1,
  });

  drawCentered(page, fonts, 'கல்வி வாயில் · Kalvi Vaayil', height - 90, 18, {
    bold: true,
    color: accent,
  });
  drawCentered(page, fonts, 'நிறைவுச் சான்றிதழ்', height - 140, 34, { bold: true });
  drawCentered(page, fonts, 'Certificate of Completion', height - 175, 22, {
    color: [0.3, 0.3, 0.35],
  });

  drawCentered(page, fonts, 'இச்சான்றிதழ் வழங்கப்படுகிறது / This is to certify that', height - 225, 14, {
    color: [0.35, 0.35, 0.4],
  });
  drawCentered(page, fonts, input.recipientName, height - 275, 36, { bold: true, color: accent });
  drawCentered(page, fonts, 'has successfully completed the workshop', height - 310, 14, {
    color: [0.35, 0.35, 0.4],
  });
  drawCentered(page, fonts, input.workshopTitle, height - 350, 26, { bold: true });

  const stats = [`Attendance ${Math.round(input.attendancePercent)}%`];
  if (input.quizScore !== null) stats.push(`Quiz ${Math.round(input.quizScore)}%`);
  drawCentered(page, fonts, stats.join('   ·   '), height - 385, 13, { color: [0.35, 0.35, 0.4] });

  const issued = input.issuedAt.toISOString().slice(0, 10);
  drawCentered(page, fonts, `Issued ${issued}   ·   No. ${input.certificateNumber}`, 95, 12, {
    color: [0.35, 0.35, 0.4],
  });

  const qrPng = await QRCode.toBuffer(input.verifyUrl, {
    margin: 1,
    width: 240,
    errorCorrectionLevel: 'M',
  });
  const qr = await pdf.embedPng(qrPng);
  page.drawImage(qr, { x: width - 150, y: 50, width: 90, height: 90 });
  page.drawText('Scan to verify', {
    x: width - 148,
    y: 40,
    size: 9,
    font: fonts.latin,
    color: rgb(0.4, 0.4, 0.45),
  });

  if (input.revoked) {
    page.drawText('REVOKED', {
      x: 220,
      y: 190,
      size: 110,
      font: fonts.latinBold,
      color: rgb(0.8, 0.1, 0.1),
      opacity: 0.25,
      rotate: degrees(20),
    });
  }

  return pdf.save();
}
