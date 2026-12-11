// Hub page (index.html): the shared theme toggle, and the Download buttons.
// A plain <a download> is not enough: browsers ignore it on file:// pages and some mobile browsers open the
// HTML instead of saving it. So the hub reads the tool from its own site and saves it as a Blob. CSP allows
// exactly that: connect-src 'self' (the hub only; every tool keeps connect-src 'none').
import { downloadBlob, initTheme, setStatus } from '../shared/ui.js';

async function downloadTool(link) {
  const fileName = link.getAttribute('download');
  const path = link.getAttribute('href');
  if (location.protocol === 'file:') {
    setStatus('This page is opened from disk: ' + fileName + ' is already on this computer, in the apps folder next to it. Open it with Open.', 'warning');
    return;
  }
  link.setAttribute('aria-busy', 'true');
  setStatus('Downloading ' + fileName + ' …', 'info');
  try {
    const response = await fetch(path, { cache: 'no-cache' });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    // octet-stream: mobile browsers save the file instead of showing the HTML.
    downloadBlob(new Blob([await response.arrayBuffer()], { type: 'application/octet-stream' }), fileName);
    setStatus('Saved ' + fileName + '. Open it from your downloads in any browser; it works without internet.', 'success');
  } catch (error) {
    setStatus('Could not download ' + fileName + ' (' + error.message + '). Check the connection and try again.', 'error');
  } finally {
    link.removeAttribute('aria-busy');
  }
}

for (const link of document.querySelectorAll('.card-download')) {
  link.addEventListener('click', (event) => {
    event.preventDefault();
    downloadTool(link);
  });
}

initTheme();
