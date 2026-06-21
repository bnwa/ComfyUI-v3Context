from __future__ import annotations

from typing import Any

from comfy_api.latest import io
from typing_extensions import override

# Custom types not available in the standard io module
Guides = io.Custom("GUIDES")
BboxDetector = io.Custom("BBOX_DETECTOR")
SegmDetector = io.Custom("SEGM_DETECTOR")
SamModel = io.Custom("SAM_MODEL")
ContextType = io.Custom("CONTEXT")
JunctionType = io.Custom("JUNCTION")

# Context entry definitions.
#
# Each tuple: (input_id, output_id, display_name, io_type)
#
# input_id      – programmatic identifier for the input socket
# output_id     – programmatic identifier for the output socket
#                 (upper-cased input_id, or upper-cased parenthesised alias)
# display_name  – human-readable label shown in the UI (None → defaults)
# io_type       – the v3 ComfyType class for this entry
_CONTEXT_ENTRIES: list[tuple[str, str, str | None, type]] = [
    ("model", "MODEL", None, io.Model),
    ("clip_1", "CLIP 1", "clip 1", io.Clip),
    ("clip_2", "CLIP 2", "clip 2", io.Clip),
    ("vae", "VAE", None, io.Vae),
    ("latent", "LATENT", None, io.Latent),
    ("latent_height", "HEIGHT", "height", io.Int),
    ("latent_width", "WIDTH", "width", io.Int),
    ("mask", "MASK", None, io.Mask),
    ("control_net", "CONTROL NET", "control net", io.ControlNet),
    ("guides", "GUIDES", None, Guides),
    ("sampler", "SAMPLER", None, io.Sampler),
    ("sigmas", "SIGMAS", None, io.Sigmas),
    ("positive", "POSITIVE", None, io.Conditioning),
    ("negative", "NEGATIVE", None, io.Conditioning),
    ("image", "IMAGE", None, io.Image),
    ("noise", "NOISE", None, io.Noise),
    ("guider", "GUIDER", None, io.Guider),
    ("upscale_model", "UPSCALE MODEL", "upscale model", io.UpscaleModel),
    ("segs", "SEGS", None, io.SEGS),
    ("bbox_detector", "BBOX DETECTOR", "bbox detector", BboxDetector),
    ("segm_detector", "SEGM DETECTOR", "segm detector", SegmDetector),
    ("sam_model", "SAM MODEL", "sam model", SamModel),
    ("seed", "SEED", None, io.Int),
    ("steps", "STEPS", None, io.Int),
    ("cfg", "CFG", None, io.Float),
    ("upscale_factor", "UPSCALE FACTOR", "upscale factor", io.Float),
    ("denoise", "DENOISE", None, io.Float),
]


class Context(io.ComfyNode):
    """Bundles common workflow values into a single context connection.

    Values not set locally are inherited from linked upstream contexts.
    """

    @override
    @classmethod
    def define_schema(cls) -> io.Schema:
        inputs: list[io.Input] = [
            ContextType.Input("context", optional=True),
        ]
        outputs: list[io.Output] = [
            ContextType.Output("CONTEXT"),
        ]

        for input_id, output_id, display_name, io_type in _CONTEXT_ENTRIES:
            # Build input
            input_kwargs: dict[str, Any] = {"optional": True}
            if display_name is not None:
                input_kwargs["display_name"] = display_name
            # Widget-capable types must be forced to socket-only mode
            if io_type in (io.Int, io.Float):
                input_kwargs["force_input"] = True
            inputs.append(io_type.Input(input_id, **input_kwargs))

            # Build output
            output_kwargs: dict[str, Any] = {}
            if display_name is not None:
                output_kwargs["display_name"] = display_name.upper()
            outputs.append(io_type.Output(output_id, **output_kwargs))

        return io.Schema(
            node_id="v3context_Context",
            display_name="Context",
            category="v3 Context",
            description=(
                "Bundles common workflow values into a single context "
                "connection. Values not set locally are inherited from "
                "linked upstream contexts."
            ),
            inputs=inputs,
            outputs=outputs,
        )

    @override
    @classmethod
    def execute(cls, **inputs: Any) -> io.NodeOutput:
        linked_ctx: dict[str, Any] | None = inputs.get("context")

        # Start with upstream resolved values, then overlay local inputs
        resolved: dict[str, Any] = {}
        if linked_ctx is not None:
            resolved.update(linked_ctx)

        for input_id, _, _, _ in _CONTEXT_ENTRIES:
            local_value = inputs.get(input_id)
            if local_value is not None:
                resolved[input_id] = local_value

        # Output order: context dict first, then each entry in definition order
        entry_outputs = tuple(resolved.get(input_id) for input_id, _, _, _ in _CONTEXT_ENTRIES)
        return io.NodeOutput(resolved, *entry_outputs)


class ContextMerge(io.ComfyNode):
    """Merges multiple contexts into one.

    Later inputs override values from earlier inputs (LILO order).
    The output context has no upstream linkage.
    """

    @override
    @classmethod
    def define_schema(cls) -> io.Schema:
        return io.Schema(
            node_id="v3context_ContextMerge",
            display_name="Context Merge",
            category="v3 Context",
            description=(
                "Merges multiple contexts into one. Later inputs "
                "override values from earlier inputs. The output "
                "context has no upstream linkage."
            ),
            inputs=[
                io.Autogrow.Input(
                    "contexts",
                    template=io.Autogrow.TemplatePrefix(
                        ContextType.Input("context"),
                        prefix="context_",
                        min=2,
                        max=10,
                    ),
                    tooltip="Context inputs to merge.",
                ),
            ],
            outputs=[
                ContextType.Output("CONTEXT"),
            ],
        )

    @override
    @classmethod
    def execute(cls, contexts: io.Autogrow.Type) -> io.NodeOutput:
        merged: dict[str, Any] = {}
        for key in sorted(contexts.keys()):
            ctx = contexts[key]
            if ctx is not None:
                merged.update(ctx)
        merged["context"] = None
        return io.NodeOutput(merged)


class ContextSwitch(io.ComfyNode):
    """Routes the first non-NONE context to the output.

    Searches variadic context inputs in FIFO order (context_0 first)
    and outputs the first value that is not NONE.
    """

    @override
    @classmethod
    def define_schema(cls) -> io.Schema:
        return io.Schema(
            node_id="v3context_ContextSwitch",
            display_name="Context Switch",
            category="v3 Context",
            description=("Searches context inputs in order and routes the first non-NONE context to the output."),
            inputs=[
                io.Autogrow.Input(
                    "contexts",
                    template=io.Autogrow.TemplatePrefix(
                        ContextType.Input("context"),
                        prefix="context_",
                        min=2,
                        max=10,
                    ),
                    tooltip="Context inputs to search, in order.",
                ),
            ],
            outputs=[
                ContextType.Output("CONTEXT"),
            ],
        )

    @override
    @classmethod
    def execute(cls, contexts: io.Autogrow.Type) -> io.NodeOutput:
        for key in sorted(contexts.keys()):
            ctx = contexts[key]
            if ctx is not None:
                return io.NodeOutput(ctx)
        return io.NodeOutput(None)


class ContextJunction(io.ComfyNode):
    """Pairs variadic context inputs with user-defined labels.

    The frontend manages dynamic paired inputs (CONTEXT socket +
    STRING label widget).  The backend composes a JUNCTION dictionary
    mapping each label to its context.
    """

    @override
    @classmethod
    def define_schema(cls) -> io.Schema:
        return io.Schema(
            node_id="v3context_ContextJunction",
            display_name="Context Junction",
            category="v3 Context",
            description=("Pairs variadic context inputs with user-defined labels, producing a JUNCTION dictionary."),
            inputs=[],
            outputs=[JunctionType.Output("JUNCTION")],
            accept_all_inputs=True,
        )

    @override
    @classmethod
    def execute(cls, **inputs: Any) -> io.NodeOutput:
        # Each kwarg key is the connected node's title (set by the
        # frontend as the input slot name).  Duplicate titles follow
        # LILO: the last connection with a given name wins.
        junction = {k: v for k, v in inputs.items() if v is not None}
        return io.NodeOutput(junction if junction else None)


class JunctionSelect(io.ComfyNode):
    """Selects a single context from a JUNCTION dictionary by label.

    The COMBO widget is dynamically populated by the frontend from
    the upstream ContextJunction's label widgets.
    """

    @override
    @classmethod
    def define_schema(cls) -> io.Schema:
        return io.Schema(
            node_id="v3context_JunctionSelect",
            display_name="Junction Select",
            category="v3 Context",
            description=("Selects a single context from a JUNCTION dictionary by label."),
            inputs=[
                JunctionType.Input("junction"),
                io.Combo.Input("select", options=["(none)"]),
            ],
            outputs=[ContextType.Output("CONTEXT")],
        )

    @override
    @classmethod
    def validate_inputs(cls, **kwargs: Any) -> bool:
        # Bypass COMBO validation — options are managed dynamically
        # by the frontend.
        return True

    @override
    @classmethod
    def execute(
        cls,
        junction: dict[str, Any] | None = None,
        select: str = "(none)",
        **kwargs: Any,
    ) -> io.NodeOutput:
        if junction and isinstance(junction, dict) and select != "(none)":
            return io.NodeOutput(junction.get(select))
        return io.NodeOutput(None)


# v1 compatibility — allows discovery via the legacy __init__.py imports
NODE_CLASS_MAPPINGS = {
    "v3context_Context": Context,
    "v3context_ContextJunction": ContextJunction,
    "v3context_ContextMerge": ContextMerge,
    "v3context_ContextSwitch": ContextSwitch,
    "v3context_JunctionSelect": JunctionSelect,
}

NODE_DISPLAY_NAME_MAPPINGS = {
    "v3context_Context": "Context",
    "v3context_ContextJunction": "Context Junction",
    "v3context_ContextMerge": "Context Merge",
    "v3context_ContextSwitch": "Context Switch",
    "v3context_JunctionSelect": "Junction Select",
}
