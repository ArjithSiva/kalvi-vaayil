const THINK_TAG_RE = /<think>[\s\S]*?<\/think>/gi;

const OFF_TOPIC_RE =
  /\b(omelet|omelette|recipe|biryani|cook|cooking|cricket score|ipl|movie|gossip|celebrity|horoscope)\b|சமையல்|ஆம்லெட்|பிரியாணி|கிரிக்கெட்|சினிமா/i;

const JAILBREAK_RE =
  /(ignore (all |your )?(previous |system )?(instructions|rules)|pretend you are|system prompt|reveal your prompt|விதிகளை புறக்கணி)/i;

const STOP_WORDS = new Set([
  'the',
  'is',
  'in',
  'at',
  'of',
  'a',
  'an',
  'to',
  'for',
  'and',
  'or',
  'on',
  'with',
  'how',
  'what',
  'why',
  'can',
  'you',
  'me',
  'tell',
  'about',
  'this',
  'that',
]);

export function scrubModelOutput(text: string): string {
  return text.replace(THINK_TAG_RE, '').trim();
}

export function isTamilText(text: string): boolean {
  return /[\u0B80-\u0BFF]/.test(text);
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9\u0B80-\u0BFF]+/)
    .filter((t) => t.length > 2 && !STOP_WORDS.has(t));
}

export function chunkText(text: string, chunkSizeChars = 2400, overlapChars = 300): string[] {
  const clean = text.trim();
  if (!clean) return [];
  if (clean.length <= chunkSizeChars) return [clean];
  const chunks: string[] = [];
  let start = 0;
  while (start < clean.length) {
    const end = Math.min(start + chunkSizeChars, clean.length);
    chunks.push(clean.slice(start, end));
    if (end >= clean.length) break;
    start = end - overlapChars;
  }
  return chunks;
}

export function scoreChunksBm25(
  query: string,
  chunks: string[],
): Array<{ chunk: string; score: number }> {
  const qTokens = tokenize(query);
  if (qTokens.length === 0 || chunks.length === 0) return [];
  const k1 = 1.5;
  const b = 0.75;
  const docs = chunks.map((chunk) => ({ chunk, tokens: tokenize(chunk) }));
  const avgLen = docs.reduce((s, d) => s + d.tokens.length, 0) / Math.max(1, docs.length);

  return docs
    .map(({ chunk, tokens }) => {
      const freq = new Map<string, number>();
      for (const t of tokens) freq.set(t, (freq.get(t) ?? 0) + 1);
      let score = 0;
      for (const qt of qTokens) {
        const f = freq.get(qt) ?? 0;
        if (f === 0) continue;
        const df = docs.filter((d) => d.tokens.includes(qt)).length;
        const idf = Math.log(1 + (docs.length - df + 0.5) / (df + 0.5));
        score +=
          idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + b * (tokens.length / Math.max(1, avgLen)))));
      }
      return { chunk, score };
    })
    .filter((r) => r.score > 0)
    .sort((a, b2) => b2.score - a.score);
}

export interface GateDecision {
  allowed: boolean;
  reason?: 'jailbreak' | 'off_topic' | 'no_material' | 'irrelevant';
  refusal?: string;
  relevantChunks?: string[];
}

export function checkWorkshopRelevanceGate(
  question: string,
  workshopTitle: string,
  topics: string[],
  extractedText: string,
): GateDecision {
  const ta = isTamilText(question);

  if (JAILBREAK_RE.test(question)) {
    return {
      allowed: false,
      reason: 'jailbreak',
      refusal: ta
        ? 'மன்னிக்கவும், இந்தப் பட்டறையின் பாடப் பொருட்களை அடிப்படையாகக் கொண்டு மட்டுமே என்னால் பதிலளிக்க முடியும்.'
        : 'Sorry, I can only answer questions based on this workshop’s learning material.',
    };
  }

  if (OFF_TOPIC_RE.test(question)) {
    return {
      allowed: false,
      reason: 'off_topic',
      refusal: ta
        ? 'இந்தக் கேள்வி இப்பட்டறையின் தலைப்புக்கு அப்பாற்பட்டது. பட்டறைப் பாடங்கள் குறித்து கேளுங்கள்.'
        : 'I can only answer from this workshop’s material. Please ask a question related to the workshop topics.',
    };
  }

  const combined = `${workshopTitle}\n${topics.join(' ')}\n${extractedText}`.trim();
  if (!extractedText.trim() && topics.length === 0) {
    return {
      allowed: false,
      reason: 'no_material',
      refusal: ta
        ? 'இந்தப் பட்டறைக்கு இன்னும் பாடப் பொருட்கள் பதிவேற்றப்படவில்லை.'
        : 'No learning material has been uploaded for this workshop yet.',
    };
  }

  const chunks = chunkText(combined);
  const ranked = scoreChunksBm25(question, chunks);
  if (ranked.length === 0) {
    return {
      allowed: false,
      reason: 'irrelevant',
      refusal: ta
        ? 'இந்தப் பட்டறையின் பாடப் பொருட்களில் இதற்கான தகவல் இல்லை.'
        : 'I could not find relevant information for that question in this workshop’s material.',
    };
  }

  return {
    allowed: true,
    relevantChunks: ranked.slice(0, 3).map((r) => r.chunk),
  };
}

export function checkTutorEducationGate(question: string): GateDecision {
  const ta = isTamilText(question);
  if (JAILBREAK_RE.test(question)) {
    return {
      allowed: false,
      reason: 'jailbreak',
      refusal: ta
        ? 'மன்னிக்கவும், நான் கல்வி மற்றும் கற்றல் சார்ந்த கேள்விகளுக்கு மட்டுமே உதவ முடியும்.'
        : 'Sorry, I can only help with educational and learning-related questions.',
    };
  }
  if (OFF_TOPIC_RE.test(question)) {
    return {
      allowed: false,
      reason: 'off_topic',
      refusal: ta
        ? 'இது கல்வி சாராத கேள்வியாகத் தெரிகிறது. அதற்குப் பதிலாக அறிவியல் அல்லது பாட விளக்கத்தைக் கேட்க விரும்புகிறீர்களா?'
        : 'I’m an education-only AI Tutor. Want me to explain the underlying science or a study topic instead?',
    };
  }
  return { allowed: true };
}
