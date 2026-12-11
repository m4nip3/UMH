(() => {
  'use strict';
  const newer = (a, b) => {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    return [...keys].every(key => (a[key] || 0) >= (b[key] || 0)) &&
      [...keys].some(key => (a[key] || 0) > (b[key] || 0));
  };
  const order = (a, b) => a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0;
  function merge(local, remote) {
    const ids = new Set([...Object.keys(local), ...Object.keys(remote)]);
    return Object.fromEntries([...ids].sort().map(id => {
      const unique = new Map([...(local[id] || []), ...(remote[id] || [])].map(head => [head.tag, head]));
      const heads = [...unique.values()].filter(head =>
        ![...unique.values()].some(other => newer(other.clock, head.clock)));
      return [id, heads.sort(order)];
    }));
  }

  function fingerprint(entry) {
    // This value is stored inside the local encrypted vault.
    const { conflict, ...content } = entry;
    const canonical = Object.fromEntries(Object.keys(content).sort().map(key => [key, content[key]]));
    return crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(canonical)))
      .then(bytes => [...new Uint8Array(bytes)].map(n => n.toString(16).padStart(2, '0')).join(''));
  }
  async function localChanges(entries, binding) {
    let counter = binding.counter;
    const cells = new Map();
    const used = new Set();
    const add = (id, head) => {
      if (!cells.has(id)) cells.set(id, []);
      cells.get(id).push(head);
    };
    const revision = (clock, value) => {
      const tick = ++counter;
      const tag = binding.device + '-' + tick;
      return { tag, clock: { ...clock, [binding.device]: tick }, value };
    };
    for (const ref of binding.refs) {
      if (ref.key === null) {
        add(ref.id, { tag: ref.tag, clock: ref.clock, value: null });
        continue;
      }
      used.add(ref.key);
      const entry = Object.hasOwn(entries, ref.key) ? entries[ref.key] : null;
      const digest = entry ? await fingerprint(entry) : null;
      if (digest === ref.hash) {
        const { conflict, ...value } = entry;
        add(ref.id, { tag: ref.tag, clock: ref.clock, value });
      } else {
        const { conflict, ...value } = entry || {};
        add(ref.id, revision(ref.clock, entry ? value : null));
      }
    }
    for (const [id, entry] of Object.entries(entries)) {
      if (used.has(id)) continue;
      const { conflict, ...value } = entry;
      add(id, revision({}, value));
    }
    return { cells: merge(Object.fromEntries(cells), {}), counter };
  }
  async function materialize(cells) {
    const entries = [], refs = [];
    let conflicts = 0;
    for (const [id, heads] of Object.entries(cells)) {
      let main = !heads.some(head => head.value === null);
      for (const head of heads) {
        const ref = { id, tag: head.tag, clock: head.clock, key: null };
        if (head.value !== null) {
          const conflict = !main;
          ref.key = main ? id : id + '~' + head.tag;
          ref.hash = await fingerprint(head.value);
          entries.push([ref.key, conflict ? { ...head.value, conflict: true } : head.value]);
          if (conflict) conflicts++;
          main = false;
        }
        refs.push(ref);
      }
    }
    return { entries: Object.fromEntries(entries), refs, conflicts };
  }
  window.UMHCloudMerge = Object.freeze({ merge, localChanges, materialize });
})();
