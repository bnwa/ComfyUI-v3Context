# ComfyUI-v3Context

A v3 ComfyUI extension that consolidates common workflow values into a single **Context** connection, reducing link spaghetti and making complex workflows easier to manage.

> [!IMPORTANT]
> This extension targets the **v3 custom node schema** (`comfy_api.latest`) and requires a recent build of ComfyUI (July 2025 or later). It will **not** load on older ComfyUI versions that predate the v3 API.

> [!WARNING]
> **Not compatible with rgthree-comfy contexts.** The `CONTEXT` type used here is distinct from rgthree's `RGTHREE_CONTEXT`. The two cannot be connected or interchanged. If you are already using rgthree context nodes in a workflow, you will need to migrate manually.

## Nodes

| Node | Description |
|---|---|
| **Context** | The core node. Exposes every context entry as an optional input and a typed output. A special `context` input/output chains multiple Context nodes — values not set locally are inherited from upstream contexts. |
| **Context Merge** | Accepts variadic context inputs and merges them in order (later inputs override earlier). Outputs a single standalone context. |
| **Context Switch** | Accepts variadic context inputs and outputs the first one that is not `NONE`. |
| **Context Junction** | Accepts variadic context inputs. Each input slot is automatically labeled with the connected node's title, composing a `JUNCTION` dictionary (title → context). Rename the connected node to change the key. |
| **Junction Select** | Accepts a `JUNCTION` input and exposes a dropdown populated with the upstream Junction's keys. Outputs the context corresponding to the selected key. Must be connected directly to a Context Junction (no intermediaries). |
| **Context Muter** | Each connected node gets an ON/OFF toggle. Toggling OFF sets the connected node to **muted** (skipped by the execution engine). Supports right-click → **Connections Layout** to flip input/output sides. |
| **Context Bypasser** | Each connected node gets an ON/OFF toggle. Toggling OFF sets the connected node to **bypassed** (inputs passed straight through without processing). Supports right-click → **Connections Layout** to flip input/output sides. |

### Context entries

The `Context` node carries the following typed entries. All are optional and default to `NONE`.

| Entry | Type | Display Name|
|---|---|---|
| `model` | `MODEL` | MODEL |
| `clip_1` | `CLIP` | CLIP 1 |
| `clip_2` | `CLIP` | CLIP 2 |
| `vae` | `VAE` | VAE |
| `latent` | `LATENT` | LATENT |
| `latent_height` | `INT` | HEIGHT |
| `latent_width` | `INT` | WIDTH |
| `mask` | `MASK` | MASK |
| `control_net` | `CONTROL_NET` | CONTROL NET |
| `guides` | `GUIDES` | GUIDES |
| `sampler` | `SAMPLER` | SAMPLER |
| `sigmas` | `SIGMAS` | SIGMAS |
| `positive` | `CONDITIONING` | POSITIVE |
| `negative` | `CONDITIONING` | NEGATIVE |
| `image` | `IMAGE` | IMAGE |
| `noise` | `NOISE` | NOISE |
| `guider` | `GUIDER` | GUIDER |
| `upscale_model` | `UPSCALE_MODEL` | UPSCALE MODEL |
| `segs` | `SEGS` | SEGS |
| `bbox_detector` | `BBOX_DETECTOR` | BBOX DETECTOR |
| `segm_detector` | `SEGM_DETECTOR` | SEGM DETECTOR |
| `sam_model` | `SAM_MODEL` | SAM MODEL |
| `seed` | `INT` | SEED |
| `steps` | `INT` | STEPS |
| `cfg` | `FLOAT` | CFG |
| `upscale_factor` | `FLOAT` | UPSCALE FACTOR |
| `denoise` | `FLOAT` | DENOISE |


## Installation

1. Ensure your ComfyUI installation includes the v3 API (`comfy_api.latest`). Any build from **late July 2025 onward** should work.
2. Clone this repository into `ComfyUI/custom_nodes/`:
   ```
   cd ComfyUI/custom_nodes
   git clone https://github.com/bnwa/ComfyUI-v3Context.git
   ```
3. Restart ComfyUI.

All nodes appear under the **v3 Context** category. The Context Muter and Context Bypasser appear in the node search as **Context Muter** and **Context Bypasser**.

## Acknowledgements

- [**rgthree-comfy**](https://github.com/rgthree/rgthree-comfy) by rgthree — for the original Context node concept and the Fast Muter / Fast Bypasser virtual node architecture that inspired the frontend-only toggle nodes in this extension.
- [**ComfyUI-0246**](https://github.com/Trung0246/ComfyUI-0246) by Trung0246 — for the original Junction type concept of labeled context routing that inspired Context Junction and Junction Select.

## License

GNU General Public License v3 — see [LICENSE](LICENSE).
