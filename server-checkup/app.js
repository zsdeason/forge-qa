/* The page: collects files, hands them to Checkup.check and shows the answer. */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const drop = $('drop');
  const result = $('result');
  const MAX_FILE = 40 * 1024 * 1024;
  const MAX_FILES = 600;
  const SKIP_FOLDER = /^(?:world.*|.*_nether|.*_the_end|region|entities|playerdata|userdata|stats|advancements|cache|libraries|versions|backups?|node_modules|\..*)$/i;

  function el(tag, props, children) {
    const n = Object.assign(document.createElement(tag), props || {});
    (children || []).forEach((c) => n.append(c));
    return n;
  }

  const readable = (path) => /\.(?:sk|ya?ml|log|log\.gz|txt|properties)$/i.test(path);

  // From a folder, take what a server admin would open first and leave the rest alone.
  function wantedFromFolder(path) {
    const parts = path.split('/');
    const name = parts.pop();
    if (parts.some((p) => SKIP_FOLDER.test(p))) return false;
    if (/^-/.test(name)) return false; // Skript ignores scripts that start with a dash
    return name === 'latest.log' || name === 'server.properties' || /\.(?:sk|ya?ml)$/i.test(name);
  }

  async function textOf(file) {
    if (!/\.gz$/i.test(file.name)) return file.text();
    return new Response(file.stream().pipeThrough(new DecompressionStream('gzip'))).text();
  }

  async function run(files) { // [{ path, file }]
    const ready = [];
    const skipped = [];
    for (const f of files) {
      if (!readable(f.path) || f.file.size > MAX_FILE) { skipped.push(f.path); continue; }
      try { ready.push({ name: f.path, text: await textOf(f.file) }); } catch (e) { skipped.push(f.path); }
    }
    show(ready, skipped);
  }

  function say(title, text) {
    result.hidden = false;
    result.replaceChildren(el('h2', { textContent: title }), el('p', { textContent: text }));
  }

  function show(files, skipped) {
    if (!files.length) return say('Nothing I can read there', 'Add latest.log from the logs folder, a .yml config, server.properties or a .sk script.');
    result.replaceChildren();
    result.hidden = false;
    const r = Checkup.check(files);
    const problems = r.findings.filter((f) => f.level !== 'ignore').length;
    const names = files.length === 1 ? files[0].name.split('/').pop() : files.length + ' files';
    const copy = el('button', { type: 'button', className: 'main', textContent: 'Copy report' });
    copy.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(Checkup.report(r)); copy.textContent = 'Copied'; } catch (e) {
        const box = el('textarea', { value: Checkup.report(r), readOnly: true });
        result.append(box);
        box.select();
        copy.textContent = 'Press Ctrl+C to copy';
      }
      setTimeout(() => { copy.textContent = 'Copy report'; }, 2500);
    });
    const facts = Checkup.factLine(r.facts);
    result.append(el('div', { className: 'top' }, [
      el('div', {}, [
        el('h2', { textContent: problems ? problems + (problems === 1 ? ' thing' : ' things') + ' to look at' : 'Nothing wrong found' }),
        el('p', { textContent: [facts, 'read ' + names].filter(Boolean).join(' · ') }),
      ]), copy,
    ]));
    const sheet = el('div', { className: 'sheet' });
    Checkup.LEVELS.forEach((level) => {
      const group = r.findings.filter((f) => f.level === level);
      if (!group.length) return;
      const box = el('div', { className: 'group' }, [el('h3', {}, [el('span', { textContent: group.length + ' ' }), Checkup.LABELS[level]])]);
      box.style.setProperty('--level', 'var(--' + level + ')');
      box.append(el('div', {}, group.map((f) => {
        const item = el('div', { className: 'item' }, [el('h4', { textContent: f.title }), el('p', { textContent: f.why })]);
        if (f.fix) item.append(el('p', { className: 'do', textContent: f.fix }));
        if (f.where.length) {
          const proof = el('div', { className: 'proof', tabIndex: 0 });
          f.where.forEach((w, i) => proof.append(i ? '\n' : '', el('b', { textContent: w.file.split('/').pop() + ':' + w.line + '  ' }), w.text));
          item.append(proof);
        }
        return item;
      })));
      sheet.append(box);
    });
    if (r.findings.length) result.append(sheet);
    else result.append(el('p', { textContent: 'That covers the mistakes this page knows about. If the server still acts up, add latest.log from a day when it happened.' }));
    if (skipped.length) result.append(el('p', { className: 'small', textContent: 'Not read: ' + skipped.slice(0, 5).join(', ') + (skipped.length > 5 ? ' and ' + (skipped.length - 5) + ' more' : '') }));
    result.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  }

  // Two ways to walk a dropped folder without opening the world. Chrome refuses the old one
  // when this page is opened from disk, and only Chrome and its relatives have the new one.
  async function walkHandle(dir, path, out) {
    for await (const h of dir.values()) {
      if (out.length >= MAX_FILES) return;
      if (h.kind === 'file') { if (wantedFromFolder(path + h.name)) out.push({ path: path + h.name, file: await h.getFile() }); }
      else if (!SKIP_FOLDER.test(h.name)) await walkHandle(h, path + h.name + '/', out);
    }
  }

  async function walkEntry(dir, path, out) {
    const reader = dir.createReader();
    for (;;) {
      const batch = await new Promise((ok, no) => reader.readEntries(ok, no));
      if (!batch.length) return;
      for (const e of batch) {
        if (out.length >= MAX_FILES) return;
        if (e.isFile) { if (wantedFromFolder(path + e.name)) out.push({ path: path + e.name, file: await new Promise((ok, no) => e.file(ok, no)) }); }
        else if (!SKIP_FOLDER.test(e.name)) await walkEntry(e, path + e.name + '/', out);
      }
    }
  }

  $('pick').addEventListener('click', () => $('files').click());
  $('folder').addEventListener('click', () => $('dir').click());
  $('files').addEventListener('change', (e) => { run([...e.target.files].map((f) => ({ path: f.name, file: f }))); e.target.value = ''; });
  $('dir').addEventListener('change', (e) => {
    const all = [...e.target.files].map((f) => ({ path: f.webkitRelativePath.split('/').slice(1).join('/'), file: f }));
    run(all.filter((f) => wantedFromFolder(f.path)).slice(0, MAX_FILES));
    e.target.value = '';
  });
  $('example').addEventListener('click', () => show(CheckupSamples, []));
  $('paste').addEventListener('click', () => {
    const box = $('paste-box');
    box.hidden = !box.hidden;
    $('paste').setAttribute('aria-expanded', String(!box.hidden));
    if (!box.hidden) $('text').focus();
  });
  $('check-text').addEventListener('click', () => { const text = $('text').value; if (text.trim()) show([{ name: 'pasted text', text }], []); });

  ['dragenter', 'dragover'].forEach((t) => addEventListener(t, (e) => { e.preventDefault(); drop.classList.add('over'); }));
  addEventListener('dragleave', (e) => { if (!e.relatedTarget) drop.classList.remove('over'); });
  addEventListener('drop', async (e) => {
    e.preventDefault();
    drop.classList.remove('over');
    // The browser empties the event after the first await, so take everything out of it now.
    const items = [...e.dataTransfer.items].filter((i) => i.kind === 'file').map((i) => ({
      entry: i.webkitGetAsEntry ? i.webkitGetAsEntry() : null,
      file: i.getAsFile(),
      handle: i.getAsFileSystemHandle ? i.getAsFileSystemHandle().catch(() => null) : null,
    }));
    const out = [];
    let refused = false;
    for (const { entry, file, handle } of items) {
      if (!entry || entry.isFile) { if (file) out.push({ path: file.name, file }); continue; }
      const dir = await handle;
      try { await (dir ? walkHandle(dir, '', out) : walkEntry(entry, '', out)); } catch (err) { refused = true; }
    }
    if (refused && !out.length) say('Your browser won\'t let this page read a dropped folder', 'Press "Choose a folder" and pick it there. That does the same thing.');
    else run(out);
  });
})();
