# Third-party notes

- The PRD and the source logo are provided project inputs. Desktop icons are generated from that logo. Sample layouts and benchmark templates are synthetic and defined in desktop/scripts/examples.mjs.
- The React UI includes components from the shadcn/ui New York v4 registry with local import paths. See [the upstream notice](docs/shadcn-LICENSE.txt).
- The frontend uses React, Vite, Radix UI, Tailwind CSS, Lucide, Sonner, Inter and JetBrains Mono. The native shell uses Tauri and its global shortcut plugin. Exact transitive dependency versions are in desktop/pnpm-lock.yaml and desktop/src-tauri/Cargo.lock. Font license files are copied under docs/.
- Python dependencies include Pillow, FastAPI, Uvicorn, Pydantic, MCP SDK, RapidOCR and ONNX Runtime. Resolutions are in uv.lock. The CPU extra installs RapidOCR 1.4.4 separately with PP-OCRv4 ONNX recognition/detection and a classification model. No weights are stored in the project source or wheel. SHA-256 values for the tested weights are in docs/cpu-models.sha256.
- This inventory is not a completed redistribution review. The project license is not finalized. Review all upstream license and model terms before publishing binaries or data.
