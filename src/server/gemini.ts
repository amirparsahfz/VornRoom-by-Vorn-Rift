import { GoogleGenAI, Type } from '@google/genai';

function getClient(): GoogleGenAI {
  const apiKey = process.env['GEMINI_API_KEY'];
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export async function transcribeAudioWithGemini(params: {
  base64Audio: string;
  mimeType: string;
  locale: 'fa' | 'en';
}): Promise<{ modelId: string; segments: { timestamp: string; speaker: string; text: string }[]; fullText: string }> {
  const ai = getClient();
  const modelId = 'gemini-3.5-transcribe';
  const prompt =
    params.locale === 'fa'
      ? 'این فایل صوتی کلاس آنلاین را به زبان فارسی (و اصطلاحات تخصصی انگلیسی در صورت وجود) با برچسب زمانی دقیق [MM:SS] رونوشت کن. اگر گوینده مشخص نیست از برچسب عمومی استفاده کن و هیچ بخشی را از خودت نساز.'
      : 'Transcribe this live session audio accurately with [MM:SS] timestamps. Do not fabricate missing speech.';

  const response = await ai.models.generateContent({
    model: modelId,
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: params.mimeType,
            data: params.base64Audio,
          },
        },
        { text: prompt },
      ],
    },
  });

  const text = (response.text ?? '').trim();
  if (!text) {
    throw new Error('Transcription model returned empty content.');
  }

  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const segments = lines.map((line, idx) => {
    const match = line.match(/^\[?(\d{1,2}:\d{2})\]?\s*(.*)$/);
    if (match) {
      return {
        timestamp: match[1],
        speaker: params.locale === 'fa' ? 'گوینده' : 'Speaker',
        text: match[2],
      };
    }
    const mins = String(Math.floor((idx * 15) / 60)).padStart(2, '0');
    const secs = String((idx * 15) % 60).padStart(2, '0');
    return {
      timestamp: `${mins}:${secs}`,
      speaker: params.locale === 'fa' ? 'گوینده' : 'Speaker',
      text: line,
    };
  });

  return { modelId, segments, fullText: text };
}

export async function analyzeSessionWithGemini(params: {
  sessionTitle: string;
  sessionTemplate: string;
  transcriptText: string;
  chatLines: string[];
  qaItems: { question: string; status: string; answer?: string | null }[];
  locale: 'fa' | 'en';
}) {
  const ai = getClient();
  const modelId = 'gemini-4-hydrogen';

  const contextBlock = [
    `Session Title: ${params.sessionTitle}`,
    `Session Type: ${params.sessionTemplate}`,
    `Output Language: ${params.locale === 'fa' ? 'Persian (Farsi)' : 'English'}`,
    '',
    '--- Transcript / Notes ---',
    params.transcriptText || '(No audio transcript provided; rely strictly on Q&A and discussion messages below.)',
    '',
    '--- Chat Discussion ---',
    params.chatLines.slice(0, 80).join('\n') || '(No chat messages)',
    '',
    '--- Q&A Items ---',
    params.qaItems
      .map((q, i) => `${i + 1}. [${q.status}] ${q.question}${q.answer ? ` -> Answer: ${q.answer}` : ''}`)
      .join('\n') || '(No Q&A questions)',
  ].join('\n');

  const response = await ai.models.generateContent({
    model: modelId,
    contents: contextBlock,
    config: {
      systemInstruction:
        'You are an educational session assistant. Produce concise, factual structured notes strictly grounded in the provided session transcript, chat, and Q&A. Never invent facts or claim attendance metrics. Respond in the requested output language.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          summary: { type: Type.STRING, description: 'Structured session overview paragraph.' },
          keyTopics: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Main topics covered.',
          },
          decisions: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Explicit decisions reached.',
          },
          actionItems: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Next steps or homework items.',
          },
          keyDefinitions: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Important terms or moments for student review.',
          },
          repeatedQuestionThemes: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Grouped recurring learner questions.',
          },
          unansweredQuestions: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Questions still needing instructor follow-up.',
          },
          draftReport: {
            type: Type.STRING,
            description: 'Draft post-session report for organizer review before sharing.',
          },
        },
        required: [
          'summary',
          'keyTopics',
          'decisions',
          'actionItems',
          'keyDefinitions',
          'repeatedQuestionThemes',
          'unansweredQuestions',
          'draftReport',
        ],
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim()) as Record<string, unknown>;
  return { modelId, data: parsed };
}
