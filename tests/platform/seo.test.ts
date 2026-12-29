import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { generateSeoFiles } from '../../tools/seo-pages/src/generate.js';
import { ROOT } from '../helpers.js';

function pngDimensions(filePath: string): { width: number; height: number } {
  const buf = readFileSync(filePath);
  // PNG signature: 89 50 4E 47 0D 0A 1A 0A, IHDR width at offset 16, height at offset 20 (u32 BE)
  expect(buf[0]).toBe(0x89);
  expect(buf[1]).toBe(0x50);
  expect(buf[2]).toBe(0x4e);
  expect(buf[3]).toBe(0x47);
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

describe('SEO, Open Graph & Programmatic Static Pages', () => {
  const SITE = 'https://openkey-alpha.vercel.app';
  const emitted = generateSeoFiles(SITE);
  const byName = new Map(emitted.map((f) => [f.fileName, f.source]));

  it('index.html has clean SEO metadata, no meta keywords, valid JSON-LD, and canonical/OG placeholders', () => {
    const html = readFileSync(path.join(ROOT, 'apps/web/index.html'), 'utf8');
    expect(html).not.toMatch(/<meta[^>]+name="keywords"/i);
    expect(html).not.toMatch(/og:locale:alternate/i);
    expect(html).toContain('<link rel="canonical" href="__SITE_URL__/" />');
    expect(html).toContain('<meta property="og:image" content="__SITE_URL__/og.png" />');
    expect(html).toContain('<meta name="twitter:card" content="summary_large_image" />');
    expect(html).toContain('href="/brands/"');
    expect(html).toContain('href="/guides/hall-effect-keyboards/"');

    const ldMatch = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    expect(ldMatch).not.toBeNull();
    const ld = JSON.parse(ldMatch![1]!.replaceAll('__SITE_URL__', SITE)) as {
      '@graph': { '@type': string }[];
    };
    const types = ld['@graph'].map((n) => n['@type']);
    expect(types).toContain('WebSite');
    expect(types).toContain('WebApplication');
    expect(types).toContain('SoftwareApplication');
  });

  it('titles and descriptions fit a search result, and the app keeps the title of index.html', () => {
    const plain = (s: string) =>
      s
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .trim();
    const html = readFileSync(path.join(ROOT, 'apps/web/index.html'), 'utf8');
    const title = plain(html.match(/<title>([^<]+)<\/title>/)![1]!);
    const app = readFileSync(path.join(ROOT, 'apps/web/src/app/App.tsx'), 'utf8');
    expect(app).toContain(`'${title}'`);
    const pages = emitted.filter((f) => f.fileName.endsWith('.html'));
    for (const [name, page] of [
      ['index.html', html] as const,
      ...pages.map((f) => [f.fileName, String(f.source)] as const),
    ]) {
      const t = plain(page.match(/<title>([^<]+)<\/title>/)![1]!);
      const d = plain(page.match(/name="description"\s+content="([^"]+)"/)![1]!);
      expect(t.length, `${name}: ${t}`).toBeLessThanOrEqual(65);
      expect(d.length, `${name}: ${d}`).toBeLessThanOrEqual(160);
    }
  });

  it('explains Bluetooth and the cable on a page the app links to', () => {
    const guide = String(byName.get('guides/bluetooth-or-cable/index.html'));
    expect(guide).toContain('Switch the keyboard to wired');
    expect(guide).toContain('AULA F75');
    expect(guide).not.toContain('mouse');
  });

  it('main OG PNG and all brand OG PNGs are valid 1200x630 PNGs', () => {
    expect(pngDimensions(path.join(ROOT, 'apps/web/public/og.png'))).toEqual({
      width: 1200,
      height: 630,
    });
    const brandDir = path.join(ROOT, 'apps/web/public/og/brands');
    const files = readdirSync(brandDir).filter((f) => f.endsWith('.png'));
    expect(files.length).toBeGreaterThanOrEqual(15);
    for (const f of files) {
      expect(pngDimensions(path.join(brandDir, f)), f).toEqual({ width: 1200, height: 630 });
    }
  });

  it('generates robots.txt, sitemap.xml, 404.html, seo.css, and 200+ unique static pages', () => {
    expect(byName.get('robots.txt')).toBe(
      `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`,
    );
    expect(byName.has('seo.css')).toBe(true);
    expect(byName.has('404.html')).toBe(true);

    const sitemap = byName.get('sitemap.xml')!;
    expect(sitemap).toContain(`<loc>${SITE}/</loc>`);
    expect(sitemap).toContain(`<loc>${SITE}/brands/royal-kludge/</loc>`);
    expect(sitemap).toContain(`<loc>${SITE}/guides/hall-effect-keyboards/</loc>`);
    expect(sitemap).toContain(`<loc>${SITE}/guides/linux-keyboard-configurator/</loc>`);
    expect(sitemap).toContain(`<loc>${SITE}/protocols/sparklink/</loc>`);
    expect(sitemap).toContain(`<loc>${SITE}/protocols/zmk-studio/</loc>`);
    expect(byName.get('protocols/zmk-studio/index.html')).toContain('Web Serial');
    expect(byName.get('keyboards/keychron-v1-max/index.html')).toContain(
      '/#/compat?model=3434%3A0913',
    );
    expect(byName.get('keyboards/nuphy-air75-v2/index.html')).toContain(
      'Physical testing is pending.',
    );
    expect(sitemap).not.toContain('404.html');

    const htmlPages = emitted.filter((f) => f.fileName.endsWith('.html'));
    expect(htmlPages.length).toBeGreaterThan(200);

    const titles = new Set<string>();
    const canonicals = new Set<string>();
    for (const { fileName, source } of htmlPages) {
      const page = { fileName, source: String(source) };
      const title = page.source.match(/<title>([^<]+)<\/title>/)?.[1];
      const desc = page.source.match(/<meta name="description" content="([^"]+)"/)?.[1];
      const canonical = page.source.match(/<link rel="canonical" href="([^"]+)"/)?.[1];
      expect(title, page.fileName).toBeTruthy();
      expect(desc, page.fileName).toBeTruthy();
      expect(canonical, page.fileName).toMatch(new RegExp(`^${SITE}/`));
      expect(titles.has(title!), `duplicate title: ${title}`).toBe(false);
      // A renamed page names the page it leads to, which must exist.
      const target = page.source.match(/http-equiv="refresh" content="0; url=\/([^"]+)"/)?.[1];
      if (target) {
        expect(canonical).toBe(`${SITE}/${target}`);
        expect(byName.has(`${target}index.html`), target).toBe(true);
        continue;
      }
      expect(canonicals.has(canonical!), `duplicate canonical: ${canonical}`).toBe(false);
      titles.add(title!);
      canonicals.add(canonical!);
      // Strict CSP hygiene: no inline <style> or executable <script>
      expect(page.source, page.fileName).not.toMatch(/<style[\s>]/i);
      expect(page.source, page.fileName).not.toMatch(/<script(?![^>]*application\/ld\+json)/i);
      expect(page.source, page.fileName).not.toMatch(/<meta[^>]+name="keywords"/i);
    }

    expect(byName.get('404.html')).toContain('noindex, follow');
  });
});
