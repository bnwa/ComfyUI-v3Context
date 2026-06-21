/**
 * Context Muter & Context Bypasser — virtual frontend nodes that
 * toggle connected nodes' execution modes.
 *
 * These nodes have no Python backend.  They live entirely in the
 * frontend and manipulate the LiteGraph `node.mode` property of
 * connected nodes so the ComfyUI execution engine will mute or
 * bypass them when the workflow is queued.
 */
import { app } from "../../scripts/app.js";

// ── LiteGraph execution modes ────────────────────────────────────
const MODE_ALWAYS = 0;
const MODE_MUTE = 2;
const MODE_BYPASS = 4;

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

/**
 * Collect every real (non-pass-through) node connected to any of
 * `host`'s input slots, preserving slot order.
 */
function getAllLinkedNodes(host) {
    const out = [];
    if (!host?.inputs) return out;
    for (let i = 0; i < host.inputs.length; i++) {
        const n = resolveInputNode(host, i);
        if (n) out.push(n);
    }
    return out;
}

// ── Connection-layout helpers ─────────────────────────────────────

/**
 * Compute the canvas position of a connection slot, respecting
 * the node's `connections_layout` property ([inputSide, outputSide]).
 *
 * Supports "Left" and "Right" sides.  The default layout is
 * ["Left", "Right"] (standard LiteGraph convention).
 */
function getConnectionPosForLayout(node, isInput, slotNumber, out) {
    out = out || [0, 0];
    const layout = node.properties?.connections_layout || ["Left", "Right"];
    const side = isInput ? layout[0] : layout[1];
    const slotList = node[isInput ? "inputs" : "outputs"];
    const cxn = slotList?.[slotNumber];
    if (!cxn) return out;

    const offset = LiteGraph.NODE_SLOT_HEIGHT * 0.5;

    // Set the link-direction so noodles curve the right way.
    cxn.dir = side === "Right" ? LiteGraph.RIGHT : LiteGraph.LEFT;

    if (node.flags?.collapsed) {
        const w = node._collapsed_width || LiteGraph.NODE_COLLAPSED_WIDTH;
        out[0] = node.pos[0] + (side === "Right" ? w : 0);
        out[1] = node.pos[1] - LiteGraph.NODE_TITLE_HEIGHT * 0.5;
        return out;
    }

    // Hide labels when a slot sits on the "wrong" side
    // (input drawn on the right, or output drawn on the left)
    // because LiteGraph renders label text outside the node body.
    const shouldHide =
        (side === "Left" && !isInput) || (side === "Right" && isInput);
    if (shouldHide) {
        if (!cxn._layout_label_hidden) {
            cxn._layout_label_hidden = true;
            cxn._layout_old_label = cxn.label;
        }
        cxn.label = " ";
    } else if (cxn._layout_label_hidden) {
        cxn._layout_label_hidden = false;
        cxn.label = cxn._layout_old_label;
        cxn._layout_old_label = undefined;
    }

    out[0] =
        node.pos[0] + (side === "Right" ? node.size[0] + 1 - offset : offset);
    out[1] =
        node.pos[1] +
        (slotNumber + 0.7) * LiteGraph.NODE_SLOT_HEIGHT +
        (node.constructor.slot_start_y || 0);
    return out;
}

/**
 * Patch the prototype of `nodeClass` so that connection slots
 * honour the `connections_layout` property, and add a right-click
 * menu item to toggle between layouts.
 */
function addConnectionLayoutSupport(nodeClass, layouts) {
    // --- position overrides ---
    nodeClass.prototype.getConnectionPos = function (isInput, slot, out) {
        return getConnectionPosForLayout(this, isInput, slot, out);
    };
    nodeClass.prototype.getInputPos = function (slot) {
        return getConnectionPosForLayout(this, true, slot, [0, 0]);
    };
    nodeClass.prototype.getOutputPos = function (slot) {
        return getConnectionPosForLayout(this, false, slot, [0, 0]);
    };

    // --- right-click menu ---
    const subOptions = layouts.map((l) => l[0] + " → " + l[1]);

    const origMenu = nodeClass.prototype.getExtraMenuOptions;
    nodeClass.prototype.getExtraMenuOptions = function (canvas, options) {
        origMenu?.call(this, canvas, options);

        // Insert after "Shape" (or at the end).
        let idx = options.findIndex((o) => o?.content?.includes("Shape"));
        idx = idx >= 0 ? idx + 1 : options.length;
        options.splice(idx, 0, null); // separator
        idx++;

        const node = this;
        options.splice(idx, 0, {
            content: "Connections Layout",
            has_submenu: true,
            callback(_value, _opts, event, parentMenu) {
                new LiteGraph.ContextMenu(
                    subOptions.map((s) => ({ content: s })),
                    {
                        event,
                        parentMenu,
                        callback(subValue) {
                            const picked = subValue?.content;
                            if (!picked) return;
                            const parts = picked.split(" → ");
                            node.properties = node.properties || {};
                            node.properties.connections_layout = [
                                parts[0],
                                parts[1],
                            ];
                            node.graph?.setDirtyCanvas(true, true);
                        },
                    },
                );
            },
        });
    };
}

// ── Node class factory ───────────────────────────────────────────

/**
 * Build a virtual LiteGraph node class that acts as a toggle
 * control panel for connected nodes.
 *
 * @param {object}  opts
 * @param {string}  opts.nodeType  – unique LiteGraph type string
 * @param {string}  opts.nodeTitle – display title
 * @param {number}  opts.modeOn   – mode when toggle is ON  (active)
 * @param {number}  opts.modeOff  – mode when toggle is OFF (muted / bypassed)
 */
function createContextModeChanger({ nodeType, nodeTitle, modeOn, modeOff }) {
    class ModeChanger extends LGraphNode {
        constructor(title = nodeTitle) {
            super(title);
            this.isVirtualNode = true;
            this.properties = this.properties || {};
            this.widgets = this.widgets || [];
            this._stabilizeTimer = null;

            // One empty input (accepts anything) + a pass-through output.
            this.addInput("", "*");
            this.addOutput("OPT_CONNECTION", "*");
        }

        // ── Input-slot management ──────────────────────────────────

        /**
         * Keep exactly one empty slot at the bottom; remove any
         * disconnected slots from the middle; label connected slots
         * with the resolved target node's title.
         */
        _stabilizeInputs() {
            let changed = false;

            // Ensure the last slot is empty so the user can always add more.
            const last = this.inputs?.[this.inputs.length - 1];
            if (last?.link != null) {
                this.addInput("", "*");
                changed = true;
            }

            // Walk backwards so removals don't shift indices we haven't visited.
            for (let i = (this.inputs?.length ?? 0) - 2; i >= 0; i--) {
                const input = this.inputs[i];
                if (!input?.link) {
                    this.removeInput(i);
                    changed = true;
                } else {
                    const resolved = resolveInputNode(this, i);
                    const name = resolved?.title ?? "";
                    if (input.name !== name) {
                        input.name = name;
                        changed = true;
                    }
                }
            }
            return changed;
        }

        // ── Toggle-widget management ───────────────────────────────

        /**
         * Create / update / trim toggle widgets so there is exactly
         * one per linked node, in the same order.
         */
        _stabilizeWidgets(linkedNodes) {
            let changed = false;

            for (let i = 0; i < linkedNodes.length; i++) {
                const node = linkedNodes[i];
                let widget = this.widgets?.[i];

                // Create a new toggle if we don't have one at this index.
                if (!widget) {
                    widget = this.addWidget("toggle", "", false, "", {
                        on: "ON",
                        off: "OFF",
                    });
                    changed = true;
                }

                // Sync name and value to the connected node's current state.
                const name = `Enable ${node.title}`;
                const value = node.mode === modeOn;

                if (widget.name !== name) {
                    widget.name = name;
                    changed = true;
                }
                if (widget.value !== value) {
                    widget.value = value;
                    changed = true;
                }
                widget.options = { on: "ON", off: "OFF" };

                // Wire the click handler (re-assigned every pass so it
                // always references the correct node even after re-ordering).
                widget.callback = () => {
                    const turning_on = node.mode !== modeOn;
                    node.mode = turning_on ? modeOn : modeOff;
                    widget.value = turning_on;
                };
            }

            // Trim widgets that no longer have a corresponding node.
            if (this.widgets && this.widgets.length > linkedNodes.length) {
                this.widgets.length = linkedNodes.length;
                changed = true;
            }
            return changed;
        }

        // ── Stabilisation loop ─────────────────────────────────────

        _doStabilize() {
            if (!this.graph) return;

            let dirty = this._stabilizeInputs();
            const linked = getAllLinkedNodes(this);
            dirty = this._stabilizeWidgets(linked) || dirty;

            if (dirty) {
                this.setSize(this.computeSize());
                this.graph?.setDirtyCanvas?.(true, true);
            }

            // Poll again after a delay to catch external mode changes.
            this._scheduleStabilize(500);
        }

        _scheduleStabilize(ms = 100) {
            if (this._stabilizeTimer != null) return;
            this._stabilizeTimer = setTimeout(() => {
                this._stabilizeTimer = null;
                this._doStabilize();
            }, ms);
        }

        // ── LiteGraph lifecycle hooks ──────────────────────────────

        onConnectionsChange(_type, _index, _connected, _linkInfo, _ioSlot) {
            this._scheduleStabilize();
        }

        onAdded() {
            this._scheduleStabilize();
        }

        onRemoved() {
            if (this._stabilizeTimer != null) {
                clearTimeout(this._stabilizeTimer);
                this._stabilizeTimer = null;
            }
        }

        // ── Registration ───────────────────────────────────────────

        static setUp() {
            LiteGraph.registerNodeType(nodeType, this);
            // LiteGraph.registerNodeType resets `category`, so set it after.
            this.category = "v3 Context";

            addConnectionLayoutSupport(this, [
                ["Left", "Right"],
                ["Right", "Left"],
            ]);
        }
    }

    // Static properties read by LiteGraph during registration.
    ModeChanger.type = nodeType;
    ModeChanger.title = nodeTitle;
    ModeChanger.collapsible = false;

    return ModeChanger;
}

// ── Concrete node classes ────────────────────────────────────────

const ContextMuterNode = createContextModeChanger({
    nodeType: "Context Muter",
    nodeTitle: "Context Muter",
    modeOn: MODE_ALWAYS,
    modeOff: MODE_MUTE,
});

const ContextBypasserNode = createContextModeChanger({
    nodeType: "Context Bypasser",
    nodeTitle: "Context Bypasser",
    modeOn: MODE_ALWAYS,
    modeOff: MODE_BYPASS,
});

// ── ComfyUI extension registration ──────────────────────────────

app.registerExtension({
    name: "v3context.ContextMuter",
    registerCustomNodes() {
        ContextMuterNode.setUp();
    },
    loadedGraphNode(node) {
        if (node.type === ContextMuterNode.type) {
            node._scheduleStabilize?.();
        }
    },
});

app.registerExtension({
    name: "v3context.ContextBypasser",
    registerCustomNodes() {
        ContextBypasserNode.setUp();
    },
    loadedGraphNode(node) {
        if (node.type === ContextBypasserNode.type) {
            node._scheduleStabilize?.();
        }
    },
});
