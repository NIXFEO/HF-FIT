#!/usr/bin/env node
import { load, getModels, dataDir } from './server/store.mjs';
import { computeFit, formatParams } from './server/fit.mjs';
import { runScan, schedule, scanStatus } from './server/scan.mjs';

const [cmd, ...args] = process.argv.slice(2);

function machine() {
  const st = load();
  return st.machines.find((m) => m.id === 'local') || st.machines[0];
}

function printStatus() {
  const st = load();
  const m = machine();
  const unread = st.events.filter((e) => !e.read).length;
  if (m) {
    console.log(`\n  HF Fit — ${m.name}`);
    console.log(`  ${m.gpuName || m.cpu} · ${m.ramGb} GB RAM · ${m.vramGb} GB VRAM · ${m.bandwidthGbps} GB/s`);
  } else {
    // La machine locale est detectee au demarrage du serveur.
    console.log('\n  HF Fit — machine not detected yet: run `npm start` once.');
  }
  console.log(`  Known models : ${Object.keys(st.models).length} · Watchlist: ${st.watch.length} · Unread: ${unread}`);
  console.log(`  Last scan    : ${st.meta.lastScanAt ? new Date(st.meta.lastScanAt).toLocaleString() : 'never'}`);
  if (st.meta.lastError) console.log(`  Last error   : ${st.meta.lastError}`);
  console.log(`  Data         : ${dataDir()}\n`);
}

async function main() {
  if (!cmd || cmd === 'status') return printStatus();

  if (cmd === 'scan') {
    const mode = args[0] || 'new';
    process.stdout.write(`Scan (${mode})… `);
    const r = await runScan({ mode });
    console.log(JSON.stringify(r));
    return;
  }

  if (cmd === 'list') {
    const st = load();
    const m = machine();
    const rows = getModels()
      .map((model) => ({ model, fit: computeFit(model, m, st.settings) }))
      .filter((r) => r.fit.best && r.fit.verdict !== 'no')
      .sort((a, b) => b.fit.score - a.fit.score)
      .slice(0, Number(args[0]) || 25);
    if (!rows.length) return console.log('Empty catalog: run `npm run scan -- seed`.');
    console.log(`\n  Compatible with ${m.name} (${m.vramGb} GB VRAM / ${m.ramGb} GB RAM)\n`);
    for (const { model, fit } of rows) {
      const b = fit.best;
      console.log(
        `  ${fit.verdictLabel.padEnd(18)} ${String(b.label).padEnd(9)} ${String(b.memGb + ' GB').padEnd(9)} ${(b.tokensPerSec == null ? '? t/s' : '~' + b.tokensPerSec + ' t/s').padEnd(10)} ${model.id}`,
      );
    }
    console.log('');
    return;
  }

  if (cmd === 'watch') {
    const { addWatch, removeWatch } = await import('./server/store.mjs');
    const [action, id] = args;
    if (action === 'add' && id) { addWatch(id); console.log('added:', id); }
    else if ((action === 'rm' || action === 'remove') && id) { removeWatch(id); console.log('removed:', id); }
    else {
      const st = load();
      if (!st.watch.length) console.log('Watchlist is empty.');
      for (const w of st.watch) console.log(` ${w.kind.padEnd(7)} ${w.id}`);
    }
    return;
  }

  if (cmd === 'daemon') {
    printStatus();
    await runScan({ mode: load().meta.seededAt ? 'new' : 'seed' });
    schedule();
    console.log('  Watching. Press Ctrl+C to stop.\n');
    setInterval(() => {
      const s = scanStatus();
      if (s.running) process.stdout.write(`  ${s.phase} ${s.done}/${s.total}\n`);
    }, 15_000);
    return;
  }

  console.log(`Commands: status | scan [new|seed|watch|backfill] | list [n] | watch [add|rm] <id> | daemon`);
}

main().catch((e) => {
  console.error('Error:', e.message);
  process.exit(1);
});
