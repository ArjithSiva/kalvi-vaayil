import mammoth from 'mammoth';
import { extractText, getDocumentProxy } from 'unpdf';
import type { StoragePort } from '../../ports/storage.js';
import { ResourceModel } from './schema.js';

const MAX_DOWNLOAD_BYTES = 25 * 1024 * 1024;
const MAX_TEXT_CHARS = 100_000;

export async function documentText(bytes: Buffer): Promise<string> {
  if (bytes.subarray(0, 5).toString() === '%PDF-') {
    const pdf = await getDocumentProxy(new Uint8Array(bytes));
    const { text } = await extractText(pdf, { mergePages: true });
    return text;
  }
  // .docx files are zip archives.
  if (bytes.subarray(0, 2).toString() === 'PK') {
    return (await mammoth.extractRawText({ buffer: bytes })).value;
  }
  return '';
}

/** Saves the text of an uploaded PDF or Word file so the workshop AI chat can answer from it. */
export async function extractResourceText(
  resourceId: string,
  storage: StoragePort,
): Promise<number> {
  const resource = await ResourceModel.findOne({ _id: resourceId, deletedAt: null });
  if (!resource?.filePublicId) return 0;
  const res = await fetch(storage.getPublicUrl(resource.filePublicId, 'raw'), {
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) {
    throw new Error(`Could not download the document: ${res.status}`);
  }
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length > MAX_DOWNLOAD_BYTES) return 0;
  const text = (await documentText(bytes)).replace(/\s+\n/g, '\n').trim().slice(0, MAX_TEXT_CHARS);
  await ResourceModel.updateOne({ _id: resource._id }, { $set: { extractedText: text } });
  return text.length;
}
