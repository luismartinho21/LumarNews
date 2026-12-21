import { Buffer } from 'node:buffer';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { EdgeTTS } from 'node-edge-tts';

export const handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: 'Method Not Allowed' };
  }

  const tmpFile = path.join(os.tmpdir(), `lumarnews-tts-${crypto.randomUUID()}.mp3`);

  try {
    const { text } = JSON.parse(event.body || '{}');

    if (!text || typeof text !== 'string' || !text.trim()) {
      return { statusCode: 400, body: 'Missing text parameter' };
    }

    const cleanText = text.replace(/\s+/g, ' ').trim().slice(0, 1500);

    const tts = new EdgeTTS({
      voice: 'pt-PT-DuarteNeural',
      lang: 'pt-PT',
      outputFormat: 'audio-24khz-48kbitrate-mono-mp3',
      rate: '+2%',
      pitch: '-2Hz',
      timeout: 15000,
    });

    await tts.ttsPromise(cleanText, tmpFile);
    const audioBuffer = await fs.readFile(tmpFile);

    return {
      statusCode: 200,
      headers: {
        'Content-Type': 'audio/mpeg',
        'Cache-Control': 'public, max-age=3600',
      },
      body: Buffer.from(audioBuffer).toString('base64'),
      isBase64Encoded: true,
    };
  } catch (error) {
    console.error('TTS Function error:', error);
    return { statusCode: 500, body: 'Internal Server Error' };
  } finally {
    await fs.unlink(tmpFile).catch(() => {});
  }
};
