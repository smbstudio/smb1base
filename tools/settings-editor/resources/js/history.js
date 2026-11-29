// Undo history for a tree of plain objects and arrays that is edited in place.
// Restoring puts the old contents back into the same objects rather than making new ones, so
// anything keyed on them (such as which cards are expanded) still applies afterwards.
function createHistory(root, limit = 200) {
  const snapshot = tab => {
    const nodes = [];
    const walk = v => {
      if (v === null || typeof v !== "object") return;
      nodes.push([v, Array.isArray(v) ? [...v] : { ...v }]);
      Object.values(v).forEach(walk);
    };
    walk(root);
    return { json: JSON.stringify(root), nodes, tab };
  };

  const restore = ({ nodes }) => {
    for (const [node, copy] of nodes) {
      if (Array.isArray(node)) {
        node.splice(0, node.length, ...copy);
      } else {
        // Clearing first keeps the original key order, which matters when saving
        for (const key of Object.keys(node)) delete node[key];
        Object.assign(node, copy);
      }
    }
  };

  let present = snapshot(), past = [], future = [], lastGroup = null;

  // Moves one step between the stacks, returning the tab where that edit was made
  const step = (from, to, tabOfStep) => {
    if (!from.length) return null;
    const next = from.pop();
    const tab = tabOfStep(present, next);
    to.push(present);
    present = next;
    lastGroup = null;
    restore(present);
    return { tab };
  };

  return {
    get canUndo() { return past.length > 0; },
    get canRedo() { return future.length > 0; },
    // Call after any edit. Consecutive edits with the same group are undone in one step.
    record(tab, group = null) {
      const json = JSON.stringify(root);
      if (json === present.json) return;
      if (group === null || group !== lastGroup) past.push(present);
      present = snapshot(tab);
      future = [];
      lastGroup = group;
      // A group that ends up back where it started is not a step
      if (past.at(-1)?.json === json) {
        past.pop();
        lastGroup = null;
      }
      if (past.length > limit) past.shift();
    },
    // Ends the current group, so the next edit is a new step
    commit() { lastGroup = null; },
    undo: () => step(past, future, current => current.tab),
    redo: () => step(future, past, (_, next) => next.tab),
  };
}

if (typeof module !== "undefined") module.exports = { createHistory };
