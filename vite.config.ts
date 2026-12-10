import { defineConfig, type Plugin } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';
import fs from 'node:fs';
import path from 'node:path';

/**
 * ビルドに組み込まれたライブラリのライセンス文を集め、
 * リポジトリ直下の THIRD_PARTY_LICENSES.txt と dist/index.html 先頭のコメントに書き出す。
 * （MIT・Apache-2.0・ISC・BSD などは、配布物に著作権表示とライセンス文を残すことを求めている）
 */
/** ライセンス文のファイルを同梱していないパッケージ → 同じリポジトリのライセンス文を持つパッケージ */
const LICENSE_FROM: Record<string, string> = {
  'react-compiler-runtime': 'react', // facebook/react リポジトリ
};

/** アプリ自身のライセンス表示（dist/index.html の先頭のコメントに入れる） */
const APP_NOTICE = `CycleTimePlanner
Copyright (C) 2026 Shu Wakabayashi

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as published
by the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program.  If not, see <https://www.gnu.org/licenses/>.

Source code: https://github.com/gdm-eng/CycleTimePlanner`;

function thirdPartyLicenses(): Plugin {
  const pkgDirs = new Set<string>();
  let outDir = 'dist';
  let root = process.cwd();

  return {
    name: 'third-party-licenses',
    apply: 'build',
    configResolved(config) {
      root = config.root;
      outDir = path.resolve(config.root, config.build.outDir);
    },
    generateBundle(_options, bundle) {
      for (const chunk of Object.values(bundle)) {
        if (chunk.type !== 'chunk') continue;
        for (const [id, info] of Object.entries(chunk.modules)) {
          if (info.renderedLength === 0) continue;
          const file = id.replace(/^\0/, '').replace(/\?.*$/, '').replace(/\\/g, '/');
          const m = file.match(/^(.*\/node_modules\/)((?:@[^/]+\/)?[^/]+)\//);
          if (m) pkgDirs.add(m[1] + m[2]);
        }
      }
    },
    writeBundle() {
      const entries = [...pkgDirs]
        .map((dir) => {
          const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
          const findLicense = (d: string) =>
            fs.readdirSync(d).filter((f) => /^(licen[cs]e|copying)/i.test(f)).sort()[0];
          let licenseFile = findLicense(dir);
          let text: string;
          if (licenseFile) {
            text = fs.readFileSync(path.join(dir, licenseFile), 'utf8').trim();
          } else if (LICENSE_FROM[pkg.name] && fs.existsSync(path.join(dir, '..', LICENSE_FROM[pkg.name]))) {
            // ライセンス文が同梱されていないが、同じリポジトリ・同じ著作権者のパッケージから借りる
            const src = path.join(dir, '..', LICENSE_FROM[pkg.name]);
            licenseFile = findLicense(src);
            text = `(License text taken from the "${LICENSE_FROM[pkg.name]}" package of the same repository)\n\n`
              + fs.readFileSync(path.join(src, licenseFile), 'utf8').trim();
          } else {
            text = '(No license file is included in this package; see the license field above.)';
          }
          return { name: pkg.name as string, version: pkg.version as string, license: String(pkg.license ?? 'UNKNOWN'), text };
        })
        .sort((a, b) => a.name.localeCompare(b.name));

      const sep = '='.repeat(78);
      const body = [
        'Third-party software notices',
        'This application includes the following open source software.',
        '',
        ...entries.map((e) => `- ${e.name}@${e.version} (${e.license})`),
        '',
        ...entries.flatMap((e) => [sep, `${e.name}@${e.version} (${e.license})`, sep, '', e.text, '']),
      ]
        .join('\n')
        .replace(/\r\n/g, '\n');

      fs.writeFileSync(path.join(root, 'THIRD_PARTY_LICENSES.txt'), body);

      const htmlPath = path.join(outDir, 'index.html');
      const html = fs.readFileSync(htmlPath, 'utf8');
      // HTMLコメントを途中で閉じないように "--" を崩す
      const comment = `<!--\n${APP_NOTICE}\n\n${body.replace(/--/g, '- -')}\n-->\n`;
      fs.writeFileSync(htmlPath, html.replace(/^(<!doctype html>\s*)/i, `$1${comment}`));
    },
  };
}

export default defineConfig({
  plugins: [react(), viteSingleFile(), thirdPartyLicenses()],
  base: './',
  test: {
    include: ['src/**/*.test.ts'],
  },
});
