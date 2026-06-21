/**
 * Frontend for ContextJunction and JunctionSelect.
 *
 * ContextJunction — manages dynamic CONTEXT input slots whose names
 *   are derived from the connected node's title.  The slot name IS
 *   the junction key: no editable label widgets.  To change a key,
 *   rename the connected node.
 *
 * JunctionSelect — dynamically populates its COMBO widget with the
 *   linked input slot names from the directly connected upstream
 *   ContextJunction.
 */
import { app } from "../../scripts/app.js";

// ── Graph-traversal helpers ──────────────────────────────────────

/** True if `node` is a transparent pass-through (reroute). */
function isPassThrough(node) {
    return node?.type?.includes("Reroute") ?? false;
}

/**
 * Follow a single input slot through any reroute nodes and return
 * the first "real" (non-pass-through) node, or null.
 */
function resolveInputNode(host, inputIndex) {
    const input = host.inputs?.[inputIndex];
    if (!input?.link || !host.graph) return null;

    const link = host.graph.links?.[input.link];
    if (!link) return null;

    let node = host.graph.getNodeById(link.origin_id);
    while (node && isPassThrough(node)) {
        const ptLink = node.inputs?.[0]?.link;
        if (ptLink == null) return null;
        const next = host.graph.links?.[ptLink];
        if (!next) return null;
        node = host.graph.getNodeById(next.origin_id);
    }
    return node ?? null;
}

// ── ContextJunction ──────────────────────────────────────────────

/**
 * Stabilise a ContextJunction node's input slots.
 *
 * Invariants maintained after every pass:
 *  • Each linked CONTEXT input is named after the connected node's
 *    title (the junction key).
 *  • There is always one empty CONTEXT slot at the bottom.
 *  • No label widgets — the slot name is the key.
 */
function stabilizeJunction(node) {
    if (!node.graph) return false;
    let changed = false;

    if (!node.inputs) node.inputs = [];

    // Clean up legacy label widgets from a previous implementation.
    if (node.widgets?.length) {
        node.widgets.length = 0;
        changed = true;
    }

    // ── Phase 1: remove unlinked inputs (skip the last/empty slot) ──
    for (let i = node.inputs.length - 2; i >= 0; i--) {
        if (node.inputs[i]?.link == null) {
            node.removeInput(i);
            changed = true;
        }
    }

    // ── Phase 2: ensure one empty slot at the end ───────────────
    if (
        node.inputs.length === 0 ||
        node.inputs[node.inputs.length - 1]?.link != null
    ) {
        node.addInput("", "CONTEXT");
        changed = true;
    }

    // ── Phase 3: name each linked input after its source node ───
    for (let i = 0; i < node.inputs.length - 1; i++) {
        const resolved = resolveInputNode(node, i);
        const title = resolved?.title || String(i + 1);
        if (node.inputs[i].name !== title) {
            node.inputs[i].name = title;
            changed = true;
        }
    }
    // Empty trailing slot
    if (node.inputs[node.inputs.length - 1].name !== "") {
        node.inputs[node.inputs.length - 1].name = "";
    }

    return changed;
}

// Debounced stabilisation per node.
const _jTimers = new WeakMap();

function scheduleJunctionStabilize(node, ms = 100) {
    if (_jTimers.has(node)) return;
    _jTimers.set(
        node,
        setTimeout(() => {
            _jTimers.delete(node);
            if (stabilizeJunction(node)) {
                node.setSize(node.computeSize());
                node.graph?.setDirtyCanvas?.(true, true);
            }
            scheduleJunctionStabilize(node, 500);
        }, ms),
    );
}

function clearJunctionTimer(node) {
    const t = _jTimers.get(node);
    if (t != null) {
        clearTimeout(t);
        _jTimers.delete(node);
    }
}

// ── JunctionSelect ───────────────────────────────────────────────

/**
 * Read linked input slot names from the directly connected upstream
 * ContextJunction and write them into the COMBO widget.
 */
function updateSelectCombo(node) {
    if (!node.graph) return;

    const selectWidget = node.widgets?.find((w) => w.name === "select");
    if (!selectWidget) return;

    const resetCombo = () => {
        selectWidget.options.values = ["(none)"];
        selectWidget.value = "(none)";
    };

    // Find the junction input slot.
    const jInput = node.inputs?.find((i) => i.name === "junction");
    if (!jInput?.link) {
        resetCombo();
        return;
    }

    // Resolve the direct upstream node (no intermediaries).
    const link = node.graph.links?.[jInput.link];
    if (!link) {
        resetCombo();
        return;
    }
    const upstream = node.graph.getNodeById(link.origin_id);
    if (!upstream || upstream.type !== "v3context_ContextJunction") {
        resetCombo();
        return;
    }

    // Collect linked input slot names (the junction keys).
    const labels = [];
    for (const input of upstream.inputs || []) {
        if (input.link != null && input.name) {
            labels.push(input.name);
        }
    }

    if (labels.length === 0) {
        resetCombo();
        return;
    }

    selectWidget.options.values = labels;
    // Preserve current selection when still valid.
    if (!labels.includes(selectWidget.value)) {
        selectWidget.value = labels[0];
    }
}

const _sTimers = new WeakMap();

function scheduleSelectUpdate(node, ms = 100) {
    if (_sTimers.has(node)) return;
    _sTimers.set(
        node,
        setTimeout(() => {
            _sTimers.delete(node);
            updateSelectCombo(node);
            scheduleSelectUpdate(node, 500);
        }, ms),
    );
}

function clearSelectTimer(node) {
    const t = _sTimers.get(node);
    if (t != null) {
        clearTimeout(t);
        _sTimers.delete(node);
    }
}

// ── Lifecycle wiring helper ──────────────────────────────────────

function patchLifecycle(node, { onConnectionsChange, onAdded, onRemoved }) {
    if (onConnectionsChange) {
        const orig = node.onConnectionsChange;
        node.onConnectionsChange = function () {
            orig?.apply(this, arguments);
            onConnectionsChange(this);
        };
    }
    if (onAdded) {
        const orig = node.onAdded;
        node.onAdded = function () {
            orig?.apply(this, arguments);
            onAdded(this);
        };
    }
    if (onRemoved) {
        const orig = node.onRemoved;
        node.onRemoved = function () {
            orig?.apply(this, arguments);
            onRemoved(this);
        };
    }
}

// ── Extension registration ───────────────────────────────────────

app.registerExtension({
    name: "v3context.ContextJunction",

    async nodeCreated(node) {
        if (
            node.type !== "v3context_ContextJunction" &&
            node.comfyClass !== "v3context_ContextJunction"
        )
            return;

        // Seed the first empty CONTEXT slot (schema declares none).
        if (!node.inputs?.length) {
            node.addInput("", "CONTEXT");
        }

        patchLifecycle(node, {
            onConnectionsChange: (n) => scheduleJunctionStabilize(n),
            onAdded: (n) => scheduleJunctionStabilize(n),
            onRemoved: (n) => clearJunctionTimer(n),
        });
    },

    loadedGraphNode(node) {
        if (node.type === "v3context_ContextJunction") {
            scheduleJunctionStabilize(node);
        }
    },
});

app.registerExtension({
    name: "v3context.JunctionSelect",

    async nodeCreated(node) {
        if (
            node.type !== "v3context_JunctionSelect" &&
            node.comfyClass !== "v3context_JunctionSelect"
        )
            return;

        patchLifecycle(node, {
            onConnectionsChange: (n) => scheduleSelectUpdate(n),
            onAdded: (n) => scheduleSelectUpdate(n),
            onRemoved: (n) => clearSelectTimer(n),
        });
    },

    loadedGraphNode(node) {
        if (node.type === "v3context_JunctionSelect") {
            scheduleSelectUpdate(node);
        }
    },
});
