// Every app and the hub: built from their sources, self-contained, CSP-hashed, valid JavaScript (DESIGN_SYSTEM.md §7).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { artifactPath, buildPage, listTools, readHubManifest, readManifest } from '../scripts/build.mjs';

const sha256 = (value) => createHash('sha256').update(value, 'utf8').digest('base64');

const tools = await listTools();

for (const name of [...tools, 'index']) {
  const label = name === 'index' ? 'index.html' : 'apps/' + name + '.html';
  test(label + ': committed page matches its sources and passes the page rules', async () => {
    const html = await buildPage(name);
    const committed = await readFile(artifactPath(name), 'utf8').catch(() => '');
    assert.ok(committed === html, label + ' is stale: run npm run build');

    const manifest = name === 'index' ? await readHubManifest() : await readManifest(name);
    const styles = [...html.matchAll(/<style>([\s\S]*?)<\/style>/g)].map((match) => match[1]);
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((match) => match[1]);
    const csp = html.match(/Content-Security-Policy" content="([^"]+)"/)?.[1];
    assert.equal(styles.length, 1, 'exactly one inline <style>');
    assert.equal(scripts.length, 1, 'exactly one inline <script>');
    assert.ok(csp, 'CSP meta tag present');

    assert.ok(csp.includes("script-src 'sha256-" + sha256(scripts[0]) + "'"), 'script hash matches');
    assert.ok(csp.includes("style-src 'sha256-" + sha256(styles[0]) + "'"), 'style hash matches');
    // Only the hub may connect, and only to its own site (the Download buttons fetch apps/<name>.html).
    assert.ok(csp.includes(name === 'index' ? "connect-src 'self';" : "connect-src 'none'"), 'connect-src');
    for (const directive of ["default-src 'none'", "form-action 'none'", "base-uri 'none'", "object-src 'none'"]) {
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

    // The hub links every tool; every tool links back to the hub, and nothing else leaves the page.
    if (name === 'index') {
      for (const tool of tools) {
        assert.ok(html.includes('href="apps/' + tool + '.html"'), 'hub links ' + tool);
        assert.ok(html.includes('download="' + tool + '.html"'), 'hub offers ' + tool + ' for download');
      }
    } else {
      assert.equal(html.split('href="../index.html"').length, 2, 'one link back to the hub');
    }
  });
}
