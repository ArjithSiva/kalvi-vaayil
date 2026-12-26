import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (rel: string) => fs.readFileSync(path.resolve(import.meta.dirname, '..', rel), 'utf8');

describe('LiveClassroom lazy bundle and Olai theme guards', () => {
  it('keeps LiveKit imports out of the landing/entry shell files', () => {
    for (const file of ['src/App.tsx', 'src/components/Layout.tsx', 'src/pages/HomePage.tsx']) {
      const src = read(file);
      expect(src).not.toMatch(/from ['"](?:livekit-client|@livekit\/components-react)['"]/);
    }
    expect(read('src/App.tsx')).toMatch(
      /lazy\(\(\) =>\s*import\(['"]\.\/pages\/LiveClassroomPage\.js['"]\)/,
    );
  });

  it('uses Olai tokens in live-classroom.css with no banned hues or glassmorphism', () => {
    const css = read('src/styles/live-classroom.css').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(css).not.toMatch(/violet|indigo|purple|magenta/i);
    expect(css).not.toMatch(/backdrop-filter|blur\(/i);
  });
});
