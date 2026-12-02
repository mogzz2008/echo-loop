// Wait until the machine has enough free memory before launching Chromium (shared box).
import fs from 'node:fs';
export async function waitForMemory(minMB = 3000, maxWaitS = 600) {
  const t0 = Date.now();
  for (;;) {
    const m = /MemAvailable:\s+(\d+)/.exec(fs.readFileSync('/proc/meminfo', 'utf8'));
    const avail = m ? +m[1] / 1024 : Infinity;
    if (avail >= minMB) return avail;
    if ((Date.now() - t0) / 1000 > maxWaitS) throw new Error(`only ${avail.toFixed(0)} MB available; not launching a browser`);
    console.log(`waiting for memory: ${avail.toFixed(0)} MB available, need ${minMB}`);
    await new Promise(r => setTimeout(r, 15000));
  }
}
