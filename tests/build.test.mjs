// Every app: built from its sources, self-contained, CSP-hashed, valid JavaScript (DESIGN_SYSTEM.md §7).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { artifactPath, buildTool, listTools, readManifest } from '../scripts/build.mjs';

const sha256 = (value) => createHash('sha256').update(value, 'utf8').digest('base64');

for (const name of await listTools()) {
  test(name + ': committed app matches its sources and passes the page rules', async () => {
    const html = await buildTool(name);
    const committed = await readFile(artifactPath(name), 'utf8').catch(() => '');
    assert.ok(committed === html, 'apps/' + name + '.html is stale: run npm run build');

    const manifest = await readManifest(name);
    const styles = [...html.matchAll(/<style>([\s\S]*?)<\/style>/g)].map((match) => match[1]);
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((match) => match[1]);
    const csp = html.match(/Content-Security-Policy" content="([^"]+)"/)?.[1];
    assert.equal(styles.length, 1, 'exactly one inline <style>');
    assert.equal(scripts.length, 1, 'exactly one inline <script>');
    assert.ok(csp, 'CSP meta tag present');

    assert.ok(csp.includes("script-src 'sha256-" + sha256(scripts[0]) + "'"), 'script hash matches');
    assert.ok(csp.includes("style-src 'sha256-" + sha256(styles[0]) + "'"), 'style hash matches');
    for (const directive of ["default-src 'none'", "connect-src 'none'", "form-action 'none'", "base-uri 'none'", "object-src 'none'"]) {
      assert.ok(csp.includes(directive), 'CSP keeps ' + directive);
    }
    assert.doesNotMatch(csp, /unsafe-inline|unsafe-eval/);
    assert.match(html, /<html lang="en" data-theme="dark">/);
    assert.ok(html.includes('v' + manifest.version), 'footer shows the version');
    assert.ok(html.includes('id="status"') && html.includes('id="themeToggle"'), 'status line and theme toggle');

    // Untrusted text goes through textContent only; no inline handlers.
    assert.equal(html.includes('innerHTML'), false);
    assert.equal(html.includes('insertAdjacentHTML'), false);
    assert.doesNotMatch(html, /\son[a-z]+="/);
    assert.equal(/\beval\(|new Function\(/.test(scripts[0]), false);

    assert.doesNotThrow(() => new Function(scripts[0]), 'the joined script is valid JavaScript');
  });
}
