"""Top-level package for v3context."""

__author__ = """bnwa"""
__email__ = "74591246+bnwa@users.noreply.github.com"
__version__ = "0.0.1"

from comfy_api.latest import ComfyExtension, io
from typing_extensions import override

from .src.nodes import (
    Context,
    ContextJunction,
    ContextMerge,
    ContextSwitch,
    JunctionSelect,
)

WEB_DIRECTORY = "./web"


class V3Context(ComfyExtension):
    @override
    async def get_node_list(self) -> list[type[io.ComfyNode]]:
        return [
            Context,
            ContextJunction,
            ContextMerge,
            ContextSwitch,
            JunctionSelect,
        ]


async def comfy_entrypoint() -> ComfyExtension:
    return V3Context()
